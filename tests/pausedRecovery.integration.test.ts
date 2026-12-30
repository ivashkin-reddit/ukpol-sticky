import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { fingerprint } from "../src/configuration/index.js";
import { onAppInstall, onRefreshCheck, onRefreshJob } from "../src/server/triggers.js";
import { submitPostAt } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { defaults, shownForm } from "./support/formFields.js";
import { readHarnessHighlights } from "./support/harnessHighlights.js";
import { refreshJobsFor, threadFormBody, storedThread } from "./support/harnessManagement.js";
import { readHarnessPostState } from "./support/harnessModeration.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";
import { status, THREADS } from "./support/writeReview.js";

const OPTIONS = { timeout: 5000 };
const NAME = "daily";
const CONFIG = {
    name: NAME,
    title: "Community chat",
    body: "Chat",
    maxComments: 2,
    enabled: true,
    sticky: true,
    slot: 1,
};
const NOW = "2026-12-30T08:40:00.000Z";
const RETRY = new Date("2026-12-30T08:55:05.000Z");
const JOB = { configName: NAME };
type Stage = "ending" | "handover" | "recorded" | "uncertain";
interface Interrupted {
    readonly world: HarnessWorld;
    readonly ports: ReturnType<typeof rotationPorts>;
    readonly id: string;
}

async function interrupted(stage: Stage): Promise<Interrupted> {
    freezeDate(NOW);
    silenceConsole("log");
    const world = createHarnessWorld(undefined);
    await onAppInstall({}, world.context);
    await seedThreadConfigs([CONFIG]);
    const ports = rotationPorts(world.context);
    const id = await submitPostAt(NOW, CONFIG.title, CONFIG.body);
    if (stage === "handover") {
        await ports.livePosts.set(NAME, id);
        await ports.livePosts.saveHandover(NAME, { newPostId: id, slot: 1 });
    } else if (stage === "ending") {
        await ports.livePosts.set(NAME, id);
        await ports.livePosts.saveEnding(NAME, { postId: id, finalNote: "" });
    } else {
        await ports.journal.store(NAME, {
            attempt: "one",
            started: Date.now(),
            version: fingerprint(CONFIG),
            kind: "post",
            manual: false,
            slot: 1,
            ...(stage === "recorded" ? { result: id } : {}),
        });
    }
    await ports.refreshJobs.replaceFor(NAME, RETRY);
    await ports.refreshStatus.recordNextRefresh(NAME, { at: RETRY, reason: "to retry it after a failure" });
    return { world, ports, id };
}

async function pauseAll(world: Pick<HarnessWorld, "deliver" | "deliverTwice">): Promise<void> {
    const { body } = await world.deliver(THREADS, { open: ["action:pauseAll"] });
    const values = defaults(shownForm(body)?.fields ?? []);
    await world.deliverTwice(THREADS, { ...values, decision: ["pause"] });
}

describe("stopping new publications while finishing recorded work", (): void => {
    devvitIt.for(["handover", "ending", "recorded"] as const)(
        "keeps the existing %s retry through Pause all and an hourly check",
        OPTIONS,
        async (stage): Promise<void> => {
            expect.assertions(5);

            const { world, ports, id } = await interrupted(stage);
            const { context } = world;
            const before = await refreshJobsFor(NAME);
            await pauseAll(world);
            const paused = await refreshJobsFor(NAME);

            await expect(storedThread(context, NAME)).resolves.toStrictEqual({ ...CONFIG, enabled: false });
            expect(paused).toStrictEqual(before);

            vi.setSystemTime(new Date("2026-12-30T08:43:15Z"));
            await onRefreshCheck({}, context);

            await expect(refreshJobsFor(NAME)).resolves.toStrictEqual(before);
            await expect(status(world)).resolves.toContain("2026-12-30 08:55 UTC");

            vi.setSystemTime(RETRY);
            await onRefreshJob(JOB, context);
            await onRefreshJob(JOB, context);

            expect({
                posts: world.submitPost.mock.calls.length,
                live: await ports.livePosts.get(NAME),
                locked: (await readHarnessPostState(id)).locked,
                pins: await readHarnessHighlights(),
                jobs: await refreshJobsFor(NAME),
                handovers: await ports.livePosts.handovers(),
                endings: await ports.livePosts.endings(),
                write: await ports.journal.read(NAME),
            }).toStrictEqual({
                posts: 0,
                live: stage === "ending" ? undefined : id,
                locked: stage === "ending",
                pins: stage === "ending" ? [] : [{ postId: id, highlightLabel: "MEGATHREAD" }],
                jobs: [],
                handovers: {},
                endings: {},
                write: undefined,
            });
        },
    );

    devvitIt(
        "replaces a distant job on a single pause without starting a second post",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { world, ports, id } = await interrupted("recorded");
            await ports.refreshJobs.replaceFor(NAME, new Date("2026-12-31T08:40:00Z"));
            await world.deliver("/internal/forms/thread", threadFormBody(CONFIG, { then: ["save-pause"] }));
            const jobs = await refreshJobsFor(NAME);

            expect(jobs).toHaveLength(1);
            expect(jobs[0]?.runAt).toStrictEqual(new Date("2026-12-30T08:40:05Z"));

            vi.setSystemTime(new Date("2026-12-30T08:40:05Z"));
            await onRefreshJob(JOB, world.context);

            await expect(ports.livePosts.get(NAME)).resolves.toBe(id);
            expect(world.submitPost).not.toHaveBeenCalled();
        },
    );

    devvitIt.for(["handover", "recorded"] as const)(
        "recovers a lost %s retry once despite duplicate hourly checks",
        OPTIONS,
        async (stage): Promise<void> => {
            expect.assertions(5);

            const { world, ports, id } = await interrupted(stage);
            await pauseAll(world);
            await ports.refreshJobs.cancelFor(NAME);
            const report = await status(world);

            expect(report).toContain("The hourly check requests a refresh");
            expect(report).not.toContain("it stays as it is until the thread resumes");

            vi.setSystemTime(new Date("2026-12-30T08:43:15Z"));
            await onRefreshCheck({}, world.context);
            const first = await refreshJobsFor(NAME);
            await onRefreshCheck({}, world.context);

            expect(first).toMatchObject([{ runAt: new Date("2026-12-30T08:43:16Z") }]);
            await expect(refreshJobsFor(NAME)).resolves.toStrictEqual(first);

            vi.setSystemTime(new Date("2026-12-30T08:43:16Z"));
            await onRefreshJob(JOB, world.context);

            expect([
                world.submitPost.mock.calls.length,
                await ports.livePosts.get(NAME),
                await refreshJobsFor(NAME),
            ]).toStrictEqual([0, id, []]);
        },
    );

    devvitIt("leaves an unknown result for review after Pause all", OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        silenceConsole("error");
        const { world, ports } = await interrupted("uncertain");
        await pauseAll(world);
        await onRefreshCheck({}, world.context);

        await expect(storedThread(world.context, NAME)).resolves.toStrictEqual({ ...CONFIG, enabled: false });
        await expect(refreshJobsFor(NAME)).resolves.toStrictEqual([]);
        await expect(ports.journal.read(NAME)).resolves.toMatchObject({ attempt: "one" });
        await expect(status(world)).resolves.toContain("Check Reddit before retrying");
        expect(world.submitPost).not.toHaveBeenCalled();
    });
});
