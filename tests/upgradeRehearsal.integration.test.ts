import { redis } from "@devvit/web/server";
import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { getThreadStatuses } from "../src/rotation/index.js";
import { onAppInstall, onAppUpgrade, onRefreshCheck, onRefreshJob } from "../src/server/triggers.js";
import { listRefreshCheckCrons, listRefreshJobs, submitPostAt } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { readHarnessHighlights, writeHarnessHighlights } from "./support/harnessHighlights.js";
import type { HarnessHighlight } from "./support/harnessHighlights.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const TEST_OPTIONS = { timeout: 5000 };
const DAILY: ThreadConfig = {
    name: "daily",
    enabled: true,
    body: "Daily",
    title: "Daily",
    slot: 1,
    frequency: "daily",
    postTime: "12:00",
    maxComments: 100,
};
const JOB = { configName: "daily" };
const MORNING = "2026-09-30T10:43:00Z";
const AFTERNOON = "2026-09-30T13:43:00Z";

async function installed(): Promise<HarnessWorld> {
    freezeDate(MORNING);
    silenceConsole("log");
    silenceConsole("error");
    silenceConsole("warn");
    const world = createHarnessWorld(undefined);
    await onAppInstall({}, world.context);
    await onRefreshCheck({}, world.context);
    return world;
}

async function withOldPost(world: Pick<HarnessWorld, "context">, config: ThreadConfig): Promise<string> {
    await seedThreadConfigs([config]);
    await rotationPorts(world.context).appliedThreadConfigs.record(config);
    const id = await submitPostAt("2026-09-30T05:00:00Z", "Old", "Daily");
    await redis.hSet("StickyPostStore", { daily: id });
    await writeHarnessHighlights([{ postId: asPostId(id) }]);
    vi.setSystemTime(new Date(AFTERNOON));
    return id;
}

async function deliverTwice(world: Pick<HarnessWorld, "context">): Promise<void> {
    await onRefreshJob(JOB, world.context);
    await onRefreshJob(JOB, world.context);
}

describe("upgrade rehearsal", (): void => {
    devvitIt(
        "catches up an overdue post once on duplicate delivery and completes the next hourly check",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = await installed();
            await withOldPost(world, DAILY);
            await onAppUpgrade({}, world.context);

            expect(
                (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string => job.runAt.toISOString()),
            ).toStrictEqual(["2026-09-30T13:43:05.000Z"]);

            await deliverTwice(world);
            vi.setSystemTime(new Date("2026-09-30T14:43:00Z"));
            await onRefreshCheck({}, world.context);

            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: "testsub",
                text: "Daily",
                title: "Daily",
            });
            expect(
                (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string => job.runAt.toISOString()),
            ).toStrictEqual(["2026-10-01T12:00:05.000Z"]);
            await expect(listRefreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
            await expect(rotationPorts(world.context).refreshCheckRuns.lastCompleted()).resolves.toStrictEqual(
                new Date("2026-09-30T14:43:00Z"),
            );
        },
    );
    devvitIt(
        "keeps an overlong legacy title isolated and rotates the corrected post with its slot",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = await installed();
            const token = "{{date EEEE d MMMM yyyy}}";
            const oldId = await withOldPost(world, { ...DAILY, title: "x".repeat(300 - token.length) + token });

            await expect(onRefreshJob(JOB, world.context)).rejects.toThrow("Title");
            expect(world.submitPost).not.toHaveBeenCalled();
            await expect(readHarnessHighlights()).resolves.toStrictEqual([{ postId: oldId }]);

            await seedThreadConfigs([DAILY]);
            await deliverTwice(world);

            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: "testsub",
                text: "Daily",
                title: "Daily",
            });
            expect((await readHarnessHighlights()).map((entry): string => entry.postId)).toStrictEqual([
                await redis.hGet("StickyPostStore", "daily"),
            ]);
        },
    );
    devvitIt(
        "isolates a rejected job, preserves the last successful time and recovers on the next check",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = await installed();
            await seedThreadConfigs([DAILY, { ...DAILY, name: "other", slot: 2 }]);
            vi.setSystemTime(new Date(AFTERNOON));
            vi.spyOn(world.context.scheduler, "runJob").mockRejectedValueOnce(new Error("queue unavailable"));

            await expect(onRefreshCheck({}, world.context)).rejects.toThrow("refresh check failed");
            await expect(listRefreshJobs()).resolves.toHaveLength(1);

            const { hourlyCheck } = await getThreadStatuses([], rotationPorts(world.context));

            expect(hourlyCheck.runs?.last).toStrictEqual(new Date(AFTERNOON));
            expect(hourlyCheck.lastCompleted).toStrictEqual(new Date(MORNING));

            await onRefreshCheck({}, world.context);

            await expect(listRefreshJobs()).resolves.toHaveLength(2);
        },
    );
    devvitIt(
        "shows a blocked handover and retries the same post when a moderator makes room",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = await installed();
            const oldPostId = await withOldPost(world, DAILY);
            const full = ["t3_a", "t3_b", "t3_c", "t3_d", "t3_e", "t3_f"].map((id: string): HarnessHighlight => ({
                postId: asPostId(id),
            }));
            await writeHarnessHighlights(full);

            await expect(onRefreshJob(JOB, world.context)).rejects.toThrow("six highlights");

            const ports = rotationPorts(world.context);
            const { threads } = await getThreadStatuses([DAILY], ports);

            expect(threads).toMatchObject([{ handover: { oldPostId }, attention: [{ kind: "failed" }] }]);
            expect(
                (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string => job.runAt.toISOString()),
            ).toStrictEqual(["2026-09-30T13:58:05.000Z"]);

            const kept = full.slice(1).reverse();
            await writeHarnessHighlights(kept);
            vi.setSystemTime(new Date("2026-09-30T13:58:05Z"));
            await onRefreshJob(JOB, world.context);

            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: "testsub",
                text: "Daily",
                title: "Daily",
            });
            expect((await readHarnessHighlights()).map((entry): string => entry.postId)).toStrictEqual([
                await redis.hGet("StickyPostStore", "daily"),
                ...kept.map(({ postId }): string => postId),
            ]);
        },
    );
});
