import { readFileSync } from "node:fs";
import { describe, expect, vi } from "vitest";
import { bindThreads, threadForms } from "../src/composition/index.js";
import { rotationPorts } from "../src/composition/ports.js";
import { onImportForm } from "../src/ui/threads/imports/importThreads.js";
import { listRefreshJobs } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { fieldNamed } from "./support/formFields.js";
import { readHarnessHighlights } from "./support/harnessHighlights.js";
import { readChanges, readStoredThreadConfigs, refreshJobsFor, storedThread } from "./support/harnessManagement.js";
import { addHarnessComment, readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const YAML = readFileSync(new URL("./fixtures/rotation-rehearsal.yaml", import.meta.url), "utf8");
const OPTIONS = { timeout: 10000 };
const RUNNING = [
    "test-daily",
    "test-weekly",
    "test-month-end",
    "test-last-sunday",
    "test-cap",
    "test-sunset",
    "test-one-off",
];

// An imported ending gets one reconciliation job so a previous live post cannot be stranded.
const INITIAL_JOBS = [...RUNNING, "test-ended"];
async function reviewed(): Promise<Readonly<{ world: HarnessWorld; token: string }>> {
    freezeDate("2027-02-27T23:30:00Z");
    silenceConsole("log");
    const world = createHarnessWorld(undefined);
    const preview = await onImportForm(
        { source: "paste", yaml: YAML },
        threadForms.imports(bindThreads(world.context)),
    );
    const value = fieldNamed(preview.showForm?.form.fields ?? [], "summaryOf")?.defaultValue;
    if (!Array.isArray(value) || typeof value[0] !== "string") {
        throw new Error("Missing import confirmation");
    }
    return { world, token: value[0] };
}
type TestWorld = Pick<HarnessWorld, "context" | "deliver" | "deliverTwice">;
function byName(first: string, second: string): number {
    return first.localeCompare(second);
}
async function refresh(world: Pick<HarnessWorld, "deliver">, name: string): Promise<void> {
    await world.deliver("/internal/jobs/refresh", { name: "RefreshStickyPosts", data: { configName: name } });
}
async function running(): Promise<HarnessWorld> {
    const { world, token } = await reviewed();
    await world.deliver("/internal/forms/import-summary", { summaryOf: [token], yaml: YAML, next: ["replace"] });
    // Deliver in slot order so each refresh observes the preceding pin.
    await INITIAL_JOBS.reduce(async (previous: Readonly<Promise<void>>, name: string): Promise<void> => {
        await previous;
        await refresh(world, name);
    }, Promise.resolve());
    return world;
}
async function current(world: Pick<HarnessWorld, "context">, name: string): Promise<string> {
    const id = await rotationPorts(world.context).livePosts.get(name);
    if (id === undefined) {
        throw new Error(`No live post for ${name}`);
    }
    return id;
}
async function cap(world: TestWorld, name: string): Promise<string> {
    const id = await current(world, name);
    await addHarnessComment(id, "First test comment");
    await addHarnessComment(id, "Second test comment");
    await world.deliverTwice("/internal/triggers/comment-create", {
        type: "CommentCreate",
        author: { name: "tester" },
        post: { id, numComments: 2 },
    });
    return id;
}
async function due(name: string): Promise<readonly Date[]> {
    const jobs = await refreshJobsFor(name);
    return jobs.map((job: Readonly<{ runAt: Date }>): Date => job.runAt);
}

describe("the importable rotation rehearsal", (): void => {
    devvitIt(
        "takes the actual summary token, starts seven threads once and leaves both controls alone",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, token } = await reviewed();
            silenceConsole("warn");

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([]);

            const body = { summaryOf: [token], yaml: YAML, next: ["replace"] };
            const first = await world.deliver("/internal/forms/import-summary", body);
            await world.deliver("/internal/forms/import-summary", body);

            expect(first.body).toHaveProperty("showToast", "Imported thread configs: added 9.");
            await expect(readStoredThreadConfigs(world.context)).resolves.toHaveLength(9);
            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(1);

            const jobs = await listRefreshJobs();

            expect(
                jobs
                    .map((job: Readonly<{ data?: Readonly<Record<string, unknown>> | undefined }>): string =>
                        String(job.data?.["configName"]),
                    )
                    .toSorted(byName),
            ).toStrictEqual(INITIAL_JOBS.toSorted(byName));
        },
    );

    devvitIt("requires fresh review after a competing monthly edit", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { world, token } = await reviewed();
        silenceConsole("warn");
        const saved = {
            name: "test-month-end",
            title: "Keep",
            body: "Keep",
            enabled: false,
            frequency: "monthly",
            monthly: "22",
            postTime: "14:00",
            maxComments: 20,
        } as const;
        await seedThreadConfigs([saved]);
        const reply = await world.deliver("/internal/forms/import-summary", {
            summaryOf: [token],
            yaml: YAML,
            next: ["replace"],
        });

        expect(JSON.stringify(reply.body)).toContain("Monthly on day 31 at 09:00 UTC");
        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([saved]);
        await expect(listRefreshJobs()).resolves.toHaveLength(0);
    });

    devvitIt("publishes only running threads and pins three posts in order", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const world = await running();

        await expect(refreshJobsFor("test-ended")).resolves.toHaveLength(0);

        const live = await rotationPorts(world.context).livePosts.all();

        expect(Object.keys(live).toSorted(byName)).toStrictEqual(RUNNING.toSorted(byName));
        expect((await readHarnessHighlights()).map((entry): string => entry.postId)).toStrictEqual([
            live["test-daily"],
            live["test-weekly"],
            live["test-month-end"],
        ]);
        expect(world.createModInboxConversation).not.toHaveBeenCalled();
    });

    devvitIt(
        "rotates once on duplicate cap delivery and leaves a locked, linked predecessor",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = await running();
            const old = await cap(world, "test-cap");
            const replacement = await current(world, "test-cap");
            const comments = await readHarnessComments(old);

            expect(replacement).not.toBe(old);
            expect(comments).toHaveLength(3);
            expect(comments[2]?.sticky).toBe(true);
            expect(comments[2]?.text).toContain(replacement.slice(3));
            await expect(readHarnessPostState(old)).resolves.toMatchObject({ locked: true });
        },
    );

    devvitIt(
        "holds a fourth cap publication and rechecks the same post once the window clears",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = await running();
            const name = "test-cap";
            vi.setSystemTime(new Date("2027-02-27T23:34:00Z"));
            await cap(world, name);
            vi.setSystemTime(new Date("2027-02-27T23:38:00Z"));
            await cap(world, name);
            vi.setSystemTime(new Date("2027-02-27T23:40:00Z"));
            const held = await cap(world, name);

            await expect(current(world, name)).resolves.toBe(held);
            await expect(due(name)).resolves.toStrictEqual([new Date("2027-02-27T23:45:00Z")]);
            expect(
                world.createModInboxConversation.mock.calls.map(
                    ([message]: readonly [Readonly<{ subject: string }>]): string => message.subject,
                ),
            ).toStrictEqual(["Sticky Manager held posts for test-cap"]);

            vi.setSystemTime(new Date("2027-02-27T23:45:01Z"));
            await refresh(world, name);
            const successor = await current(world, name);
            await refresh(world, name);

            expect(successor).not.toBe(held);
            await expect(current(world, name)).resolves.toBe(successor);
        },
    );

    devvitIt("ends a sunset at its cap and a one-off at one hour", OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        const world = await running();
        const old = await cap(world, "test-sunset");

        await expect(storedThread(world.context, "test-sunset")).resolves.toMatchObject({
            ended: true,
            enabled: false,
        });
        expect((await readHarnessComments(old))[2]?.text).toContain("Sunset reached");

        vi.setSystemTime(new Date("2027-02-28T00:30:05Z"));
        await refresh(world, "test-one-off");

        await expect(storedThread(world.context, "test-one-off")).resolves.toMatchObject({
            ended: true,
            enabled: false,
        });
        await expect(refreshJobsFor("test-one-off")).resolves.toHaveLength(0);
        expect(Object.keys(await rotationPorts(world.context).livePosts.all())).toHaveLength(5);
    });

    devvitIt.for([
        ["test-daily", "07:00", "2027-03-01"],
        ["test-weekly", "08:00", "2027-03-07"],
        ["test-month-end", "09:00", "2027-03-31"],
        ["test-last-sunday", "10:00", "2027-03-28"],
    ] as const)(
        "rotates %s on 28 February and schedules the next calendar date",
        OPTIONS,
        async ([name, time, next]): Promise<void> => {
            expect.assertions(3);

            const world = await running();
            const original = await current(world, name);
            const at = new Date(`2027-02-28T${time}:05Z`);

            await expect(due(name)).resolves.toStrictEqual([at]);

            vi.setSystemTime(at);
            await refresh(world, name);

            await expect(current(world, name)).resolves.not.toBe(original);
            await expect(due(name)).resolves.toStrictEqual([new Date(`${next}T${time}:05Z`)]);
        },
    );

    devvitIt("keeps the February rotation after an early monthly cap", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = await running();
        const old = await cap(world, "test-month-end");

        await expect(current(world, "test-month-end")).resolves.not.toBe(old);
        await expect(due("test-month-end")).resolves.toStrictEqual([new Date("2027-02-28T09:00:05Z")]);
    });
});
