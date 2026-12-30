import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { onCommentCreate, onRefreshCheck, onRefreshJob } from "../src/server/triggers.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { readHarnessHighlights } from "./support/harnessHighlights.js";
import { refreshJobsFor, storedThread, threadFormBody } from "./support/harnessManagement.js";
import { addHarnessComment } from "./support/harnessModeration.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";
import { status } from "./support/writeReview.js";

const OPTIONS = { timeout: 5000 };
const NAME = "rapid";
const OTHER = "quiet";
const CONFIG: ThreadConfig = { name: NAME, title: "Rapid", body: "Body", enabled: true, sticky: false, maxComments: 2 };
const JOB = { configName: NAME };
type Context = HarnessWorld["context"];
function at(time: string): Date {
    return new Date(`2026-12-30T12:${time}Z`);
}
async function live(context: Context): Promise<string> {
    const post = await rotationPorts(context).livePosts.get(NAME);
    if (post === undefined) {
        throw new Error("Expected a live post");
    }
    return post;
}
async function times(): Promise<readonly Date[]> {
    return (await refreshJobsFor(NAME)).map(({ runAt }: Readonly<{ runAt: Date }>): Date => runAt);
}
async function burst(context: Context, time: string): Promise<string> {
    vi.setSystemTime(at(time));
    const id = await live(context);
    await addHarnessComment(id, "One");
    await addHarnessComment(id, "Two");
    const event = { author: { name: "tester" }, post: { id, numComments: 2 } };
    await Promise.all([onCommentCreate(event, context), onRefreshJob(JOB, context), onCommentCreate(event, context)]);
    return id;
}
async function held(): Promise<Readonly<{ world: HarnessWorld; postId: string }>> {
    freezeDate(at("00:00").toISOString());
    silenceConsole("log");
    silenceConsole("error");
    silenceConsole("warn");
    const world = createHarnessWorld(undefined);
    await seedThreadConfigs([CONFIG, { ...CONFIG, name: OTHER, title: "Quiet" }]);
    await onRefreshJob(JOB, world.context);
    await burst(world.context, "04:00");
    await burst(world.context, "08:00");
    return { world, postId: await burst(world.context, "09:00") };
}

describe("the automatic publication hold", (): void => {
    devvitIt(
        "keeps a single recheck through duplicate comments, timers and hourly repair",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await held();
            const { context } = world;
            const before = await refreshJobsFor(NAME);
            await burst(context, "10:00");
            await onRefreshCheck({}, context);

            await expect(times()).resolves.toStrictEqual([at("15:00")]);
            await expect(refreshJobsFor(NAME)).resolves.toStrictEqual(before);
            await expect(status(world)).resolves.toContain("to recheck after three automatic posts");
            expect([
                await live(context),
                world.submitPost.mock.calls.length,
                world.createModInboxConversation.mock.calls.length,
            ]).toStrictEqual([postId, 3, 1]);

            await burst(context, "15:00");

            expect([(await live(context)) === postId, world.submitPost.mock.calls.length, await times()]).toStrictEqual(
                [false, 4, []],
            );
        },
    );
    devvitIt("applies a deferred pin when the cap rises during the hold", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { world, postId } = await held();
        const { context } = world;
        await world.deliver("/internal/forms/thread", threadFormBody(CONFIG, { pin: ["1"] }));
        vi.setSystemTime(at("09:01"));
        await onRefreshJob(JOB, context);
        const changed = await storedThread(context, NAME);

        expect(changed).toMatchObject({ slot: 1, sticky: true });
        await expect(readHarnessHighlights()).resolves.toStrictEqual([]);

        await world.deliver("/internal/forms/thread", threadFormBody(changed ?? CONFIG, { maxComments: 10 }));
        vi.setSystemTime(at("09:02"));
        await onRefreshJob(JOB, context);
        vi.setSystemTime(at("15:00"));
        await onRefreshJob(JOB, context);

        await expect(readHarnessHighlights()).resolves.toMatchObject([{ postId }]);
        expect([world.submitPost.mock.calls.length, await times()]).toStrictEqual([3, []]);
    });
    devvitIt("honours a pause across expiry and lets the other thread publish", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { world, postId } = await held();
        const { context } = world;
        await world.deliver("/internal/forms/thread", threadFormBody(CONFIG, { then: ["save-pause"] }));
        await onRefreshJob({ configName: OTHER }, context);

        await expect(times()).resolves.toStrictEqual([]);
        expect(world.submitPost.mock.lastCall?.[0].title).toBe("Quiet");

        vi.setSystemTime(at("15:00"));
        await onRefreshCheck({}, context);
        await onRefreshJob(JOB, context);

        await expect(live(context)).resolves.toBe(postId);
        expect([world.submitPost.mock.calls.length, await times()]).toStrictEqual([4, []]);
    });
    devvitIt(
        "preserves the original recheck when a save requests an early refresh",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await held();
            const { context } = world;
            await world.deliver("/internal/forms/thread", threadFormBody(CONFIG, { title: "Changed" }));

            await expect(storedThread(context, NAME)).resolves.toMatchObject({ title: "Changed" });

            vi.setSystemTime(at("09:01"));
            await onRefreshJob(JOB, context);

            await expect(live(context)).resolves.toBe(postId);
            await expect(times()).resolves.toStrictEqual([at("15:00")]);
            await expect(status(world)).resolves.toContain("to recheck after three automatic posts");

            vi.setSystemTime(at("15:00"));
            await onRefreshJob(JOB, context);

            expect(world.submitPost.mock.lastCall?.[0].title).toBe("Changed");
        },
    );
});
