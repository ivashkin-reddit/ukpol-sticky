import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { findingPostsById } from "../../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG, dailyPost } from "../../../../tests/support/rotationFixtures.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LastRefresh } from "../../ports.js";
import type { ThreadStatus } from "./threadStatus.js";
import { getThreadStatuses } from "./threadStatus.js";

// The status of ended and one-off threads: an ended thread needs attention only while its ending is unfinished.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ENDED: ThreadConfig = { ...DAILY_CONFIG, enabled: false, ended: true };

async function statusOf(config: ThreadConfig, livePostIds: Readonly<Record<string, string>>): Promise<ThreadStatus> {
    freezeTime("2026-04-21T10:00:00Z");
    const fakes = createFakeRotationPorts([config]);
    fakes.livePosts.all.mockResolvedValue(livePostIds);
    fakes.posts.get.mockImplementation(findingPostsById([dailyPost("t3_daily").post]));
    const [status] = (await getThreadStatuses([config], fakes.ports)).threads;
    if (status === undefined) {
        throw new Error("No status was read.");
    }

    return status;
}

describe("getThreadStatuses and the lifecycle", (): void => {
    it(
        "finds an ended thread that still has a live post and no refresh coming",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const status = await statusOf(ENDED, { "daily-thread": "t3_daily" });

            expect(status.kind === "readable" ? status.attention : undefined).toStrictEqual([
                { kind: "check", finding: { kind: "unfinished ending" } },
            ]);
        },
    );

    it("finds nothing wrong with an ended thread whose ending finished", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const status = await statusOf(ENDED, {});

        expect(status.kind === "readable" ? status.attention : undefined).toStrictEqual([]);
    });

    it(
        "keeps an old failure visible without requesting attention after the ending",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const fakes = createFakeRotationPorts([ENDED]);
            const lastRefresh: LastRefresh = {
                at: new Date("2026-04-21T09:50:00Z"),
                outcome: "failed",
                failure: "Reddit is down",
            };
            fakes.refreshStatus.read.mockResolvedValue({
                "daily-thread": {
                    lastRefresh,
                    lastSuccessAt: undefined,
                    nextRefreshAt: undefined,
                    nextRefreshReason: undefined,
                },
            });

            const [status] = (await getThreadStatuses([ENDED], fakes.ports)).threads;

            expect(status).toMatchObject({ kind: "readable", attention: [], refreshStatus: { lastRefresh } });
        },
    );

    it("counts a one-off thread's age limit as due by time", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const oneOff: ThreadConfig = { ...DAILY_CONFIG, frequency: "one-off", postTime: null, ageLimit: 48 };
        const status = await statusOf(oneOff, { "daily-thread": "t3_daily" });

        expect(status.kind === "readable" ? status.hasDueTime : undefined).toBe(true);
    });
});

describe("getThreadStatuses and an ending recorded before its thread was paused", (): void => {
    it("finds a paused thread with an unfinished ending needing attention", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        freezeTime("2026-04-21T10:00:00Z");
        const paused: ThreadConfig = { ...DAILY_CONFIG, enabled: false };
        const fakes = createFakeRotationPorts([paused]);
        fakes.livePosts.all.mockResolvedValue({ "daily-thread": "t3_daily" });
        fakes.livePosts.endings.mockResolvedValue({ "daily-thread": { postId: "t3_daily", finalNote: "" } });
        fakes.posts.get.mockImplementation(findingPostsById([dailyPost("t3_daily").post]));
        const [status] = (await getThreadStatuses([paused], fakes.ports)).threads;

        expect(status?.kind === "readable" ? status.endingPostId : undefined).toBe("t3_daily");
        expect(fakes.appliedThreadConfigs.matches).not.toHaveBeenCalled();
        expect(status?.kind === "readable" ? status.attention : undefined).toStrictEqual([
            { kind: "check", finding: { kind: "unfinished ending" } },
        ]);
    });
});
