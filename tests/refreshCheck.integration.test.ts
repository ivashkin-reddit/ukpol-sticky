import { redis } from "@devvit/redis";
import { scheduler } from "@devvit/scheduler";
import type { ScheduledCronJob } from "@devvit/scheduler";
import { describe, expect, vi } from "vitest";
import { configReadPorts, rotationPorts } from "../src/composition.js";
import { storeThreadConfigs } from "../src/configuration/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { REFRESH_CHECK_JOB_NAME } from "../src/rotation/adapters/schedulerRefreshJobs.js";
import { ensureRefreshPending, refreshAllThreads, requestRefresh, startRefreshCheck } from "../src/rotation/index.js";
import { onAppUpgrade, onModAction, onRefreshCheck } from "../src/triggers.js";
import { HARNESS_CONTEXT, listRefreshJobs, submitPostAt } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeTime } from "./support/fakeClock.js";
import { createFakeDevvitContext } from "./support/fakeDevvitContext.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

function isRefreshCheck(job: Readonly<{ name: string }>): job is ScheduledCronJob {
    return "cron" in job && job.name === REFRESH_CHECK_JOB_NAME;
}

async function refreshCheckCrons(): Promise<string[]> {
    return (await scheduler.listJobs())
        .filter(isRefreshCheck)
        .map(({ cron }: Readonly<{ cron: string }>): string => cron);
}

async function refreshJobRunTimes(): Promise<string[]> {
    return (await listRefreshJobs()).map(({ runAt }: Readonly<{ runAt: Date }>): string => runAt.toISOString());
}

async function refreshJobIds(): Promise<string[]> {
    return (await listRefreshJobs()).map(({ id }: Readonly<{ id: string }>): string => id);
}

describe("the refresh check", (): void => {
    devvitIt(
        "recovers a missed wiki event once and records the completed check",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            freezeTime("2026-04-21T10:43:00Z");
            const logSpy = silenceConsole("log");
            const { reddit } = createFakeDevvitContext();
            // The harness supplies real Redis and scheduler adapters. Only the wiki needs a stand-in.
            const context = { ...HARNESS_CONTEXT, reddit: { ...reddit, ...HARNESS_CONTEXT.reddit } };
            const ports = rotationPorts(context);
            await ports.appliedThreadConfigs.record([]);
            await ports.refreshJobs.replaceWith(new Date("2026-04-22T02:00:05Z"));
            const config: ThreadConfig = {
                name: "new-thread",
                enabled: true,
                title: "New thread",
                maxComments: 500,
                body: "New body",
            };
            reddit.getWikiPage.mockResolvedValue({ content: JSON.stringify(config), revisionId: "new-revision" });

            await onRefreshCheck({}, context);
            const ids = await refreshJobIds();
            await onModAction({ action: "wikirevise", moderator: { name: "moderator" } }, context);

            await expect(ports.threadConfigs()).resolves.toStrictEqual([config]);
            await expect(refreshJobRunTimes()).resolves.toStrictEqual(["2026-04-21T10:43:01.000Z"]);
            await expect(refreshJobIds()).resolves.toStrictEqual(ids);
            expect((await ports.refreshStatus.read()).lastCheckAt).toStrictEqual(new Date("2026-04-21T10:43:00Z"));
            expect(logSpy.mock.calls).toContainEqual([
                "The hourly refresh check stored new thread configs and requested a refresh.",
            ]);
        },
    );

    devvitIt(
        "recovers one overdue weekly refresh on upgrade and reports its previous due time",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            freezeTime("2026-04-12T02:00:05Z");
            const logSpy = silenceConsole("log");
            const ports = rotationPorts(HARNESS_CONTEXT);
            const weekly: ThreadConfig = {
                name: "weekly-thread",
                enabled: true,
                title: "Weekly thread",
                frequency: "sundays",
                postTime: "02:00",
                maxComments: 500,
                body: "Weekly body",
            };
            await storeThreadConfigs([weekly], configReadPorts(HARNESS_CONTEXT));
            await ports.appliedThreadConfigs.record([weekly]);
            const postId = await submitPostAt("2026-04-12T02:00:05Z", weekly.title, weekly.body);
            await redis.hSet("StickyPostStore", { [weekly.name]: postId });
            await ports.refreshStatus.recordSuccess(new Date());
            await ports.refreshStatus.recordNextRefresh(new Date("2026-04-19T02:00:05Z"));
            await ports.refreshJobs.replaceWith(new Date("2026-04-19T02:00:05Z"));

            vi.setSystemTime(new Date("2026-04-19T14:00:00Z"));
            await onAppUpgrade({}, HARNESS_CONTEXT);

            await expect(refreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
            await expect(refreshJobRunTimes()).resolves.toStrictEqual(["2026-04-19T14:00:05.000Z"]);
            await expect(ports.livePosts.all()).resolves.toStrictEqual({ [weekly.name]: postId });
            expect(logSpy.mock.calls).toContainEqual([
                "Before upgrade rescheduling, last hourly check unknown, last successful refresh 2026-04-12T02:00:05.000Z, next refresh due 2026-04-19T02:00:05.000Z.",
            ]);
        },
    );

    devvitIt("is scheduled once, hourly, however often it is started", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { refreshJobs } = rotationPorts(HARNESS_CONTEXT);
        await startRefreshCheck(refreshJobs);
        await startRefreshCheck(refreshJobs);

        await expect(refreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
    });

    devvitIt("requests a refresh when none is pending", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime("2026-04-21T10:43:00Z");
        silenceConsole("log");
        const ports = rotationPorts(HARNESS_CONTEXT);
        await startRefreshCheck(ports.refreshJobs);

        await ensureRefreshPending(ports);

        await expect(listRefreshJobs()).resolves.toHaveLength(1);
    });

    devvitIt("leaves a pending refresh alone", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime("2026-04-21T10:43:00Z");
        const ports = rotationPorts(HARNESS_CONTEXT);
        await requestRefresh(ports);
        const pendingIds = await refreshJobIds();

        await ensureRefreshPending(ports);

        await expect(refreshJobIds()).resolves.toStrictEqual(pendingIds);
    });

    devvitIt(
        "replaces a refresh that was due an hour ago and never ran with exactly one new refresh",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:43:00Z");
            silenceConsole("error");
            const ports = rotationPorts(HARNESS_CONTEXT);
            await requestRefresh(ports);
            vi.setSystemTime(new Date("2026-04-21T11:43:00Z"));

            await ensureRefreshPending(ports);

            await expect(refreshJobRunTimes()).resolves.toStrictEqual(["2026-04-21T11:43:01.000Z"]);
        },
    );

    devvitIt("is started again by a refresh that finds it gone", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        silenceConsole("error");
        const ports = rotationPorts(HARNESS_CONTEXT);

        await refreshAllThreads(ports);

        await expect(refreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
    });
});
