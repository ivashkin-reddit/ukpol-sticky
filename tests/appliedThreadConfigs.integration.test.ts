import { reddit, redis } from "@devvit/web/server";
import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import {
    checkRefreshes,
    refreshThreadConfig,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
} from "../src/rotation/index.js";
import { HARNESS_CONTEXT, listRefreshJobs, submitPostAt } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeTime } from "./support/fakeClock.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

const DAILY_CONFIG: ThreadConfig = {
    name: "daily-thread",
    enabled: true,
    title: "Daily thread",
    frequency: "daily",
    postTime: "12:30",
    maxComments: 200,
    body: "Daily body",
    sticky: true,
};

const EDITED_CONFIG: ThreadConfig = { ...DAILY_CONFIG, body: "Edited body" };

async function refreshJobTimes(): Promise<string[]> {
    return (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string => job.runAt.toISOString());
}

async function refreshJobIds(): Promise<string[]> {
    return (await listRefreshJobs()).map((job: Readonly<{ id: string }>): string => job.id);
}

/**
 * At 10:00, a refresh has applied DAILY_CONFIG to its live post, published at 05:00, so the next refresh is due at its
 * 12:30 rotation. Returns the live post's ID.
 */
async function refreshedDailyThread(): Promise<string> {
    freezeTime("2026-04-21T10:00:00Z");
    silenceConsole("log");
    await seedThreadConfigs([DAILY_CONFIG]);
    const postId = await submitPostAt("2026-04-21T05:00:00Z", "Daily thread", "Daily body");
    vi.setSystemTime(new Date("2026-04-21T10:00:00Z"));
    await redis.hSet("StickyPostStore", { "daily-thread": postId });
    await refreshThreadConfig("daily-thread", rotationPorts(HARNESS_CONTEXT));
    return postId;
}

describe("thread configs stored since the last refresh", (): void => {
    devvitIt(
        "keep a refresh due at once when the next refresh is rescheduled before the requested one runs",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            await refreshedDailyThread();

            await expect(refreshJobTimes()).resolves.toStrictEqual(["2026-04-21T12:30:05.000Z"]);

            // A moderator saves a new body: it is stored, and a refresh is requested to apply it.
            await seedThreadConfigs([EDITED_CONFIG]);
            await requestEveryThreadRefresh(
                rotationPorts(HARNESS_CONTEXT),
                "thread configs stored since the last refresh",
            );
            // Before that refresh runs, the thread configs are rescheduled, as an upgrade does.
            await scheduleEveryThreadRefresh(rotationPorts(HARNESS_CONTEXT));

            await expect(refreshJobTimes()).resolves.toStrictEqual(["2026-04-21T10:00:05.000Z"]);
        },
    );

    devvitIt(
        "are applied by the next refresh, which then schedules the one after for the rotation time",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const postId = await refreshedDailyThread();
            await seedThreadConfigs([EDITED_CONFIG]);

            await refreshThreadConfig("daily-thread", rotationPorts(HARNESS_CONTEXT));

            await expect(reddit.getPostById(asPostId(postId))).resolves.toHaveProperty("body", "Edited body");
            await expect(refreshJobTimes()).resolves.toStrictEqual(["2026-04-21T12:30:05.000Z"]);
        },
    );

    devvitIt(
        "are taken to be unapplied while no refresh has recorded what it applied, as after an upgrade",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            await refreshedDailyThread();
            // Live state with no applied version recorded, as before a thread config's first refresh.
            await redis.del("AppliedThreadConfigsByName");

            await scheduleEveryThreadRefresh(rotationPorts(HARNESS_CONTEXT));

            await expect(refreshJobTimes()).resolves.toStrictEqual(["2026-04-21T10:00:05.000Z"]);
        },
    );
});

describe("the refresh check, with thread configs stored since the last refresh", (): void => {
    devvitIt(
        "requests a refresh when the one their save requested was never scheduled",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            await refreshedDailyThread();
            const errorSpy = silenceConsole("error");
            // A save stored them, but its request for a refresh failed, leaving the 12:30 rotation as the only refresh.
            await seedThreadConfigs([EDITED_CONFIG]);
            vi.setSystemTime(new Date("2026-04-21T10:43:00Z"));

            await checkRefreshes(rotationPorts(HARNESS_CONTEXT));

            await expect(refreshJobTimes()).resolves.toStrictEqual(["2026-04-21T10:43:01.000Z"]);
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                "Requested a refresh of thread config daily-thread: its stored thread config was never applied, and no refresh of it was due.",
            );
        },
    );

    devvitIt("leaves alone the refresh their save requested", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        await refreshedDailyThread();
        await seedThreadConfigs([EDITED_CONFIG]);
        await requestEveryThreadRefresh(rotationPorts(HARNESS_CONTEXT), "thread configs stored since the last refresh");
        const pendingIds = await refreshJobIds();
        // The check runs before Devvit has run the requested refresh.
        vi.setSystemTime(new Date("2026-04-21T10:00:30Z"));

        await checkRefreshes(rotationPorts(HARNESS_CONTEXT));

        await expect(refreshJobIds()).resolves.toStrictEqual(pendingIds);
    });
});

describe("the pin placed, on the harness", (): void => {
    devvitIt(
        "is kept from an applied version that a failed refresh's version replaces, as after an upgrade",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const applied = rotationPorts(HARNESS_CONTEXT).appliedThreadConfigs;
            // Recorded before the pin placed had its own record: the applied version's pin is the pin placed.
            await redis.hSet("AppliedThreadConfigsByName", {
                "daily-thread": JSON.stringify({ ...DAILY_CONFIG, slot: 1 }),
            });

            // A failed refresh records the version it tried, which moves the post to slot 2.
            await applied.record({ ...DAILY_CONFIG, slot: 2 });

            await expect(applied.readPinPlaced("daily-thread")).resolves.toStrictEqual({ kind: "slot", slot: 1 });
            await expect(redis.hGet("PinsPlacedByName", "daily-thread")).resolves.toBe('{"kind":"slot","slot":1}');
        },
    );
});
