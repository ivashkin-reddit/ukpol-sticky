import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { unlabelled } from "../../../../tests/support/fakeHighlights.js";
import { findingPostsById } from "../../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import {
    COMMENT_CAP,
    DAILY_CONFIG,
    dailyPost,
    DISABLED_CONFIG,
    fullPost,
    LOOSE_CONFIG,
    STICKY_CONFIG,
} from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { writesMade } from "../../../../tests/support/writes.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { Highlight } from "../../../highlights/index.js";
import type { OwnTextRecord, RefreshStatus } from "../../ports.js";
import { getThreadStatuses } from "./threadStatus.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const OWN_TEXT: OwnTextRecord = {
    configName: "daily-thread",
    moderator: "mod_user",
    at: new Date("2026-04-20T10:02:00Z"),
};

const NO_REFRESH_STATUS: RefreshStatus = {
    lastRefresh: undefined,
    lastSuccessAt: undefined,
    nextRefreshAt: undefined,
    nextRefreshReason: undefined,
};

/**
 * Fakes over `configs`, whose live posts are `livePostIds` and whose highlights are `highlights`; the daily and sticky
 * posts can be read.
 */
function statusWorld(
    configs: readonly ThreadConfig[],
    livePostIds: Readonly<Record<string, string>>,
    highlights: readonly Highlight[] = [],
): FakeRotationPorts {
    const fakes = createFakeRotationPorts(
        configs,
        { all: async (): Promise<Readonly<Record<string, string>>> => await Promise.resolve(livePostIds) },
        highlights,
    );
    fakes.posts.get.mockImplementation(findingPostsById([dailyPost("t3_daily").post, fullPost("t3_sticky", 3).post]));
    fakes.livePosts.getCommentCap.mockResolvedValue(COMMENT_CAP);
    return fakes;
}

describe(getThreadStatuses, (): void => {
    it(
        "reads a thread config's live post, comments against its cap, refresh status and handover, and only reads",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeTime("2026-04-21T10:00:00Z");
            const fakes = statusWorld([DAILY_CONFIG], { "daily-thread": "t3_daily" }, unlabelled("t3_a", "t3_daily"));
            const refreshStatus: RefreshStatus = {
                lastRefresh: { at: new Date("2026-04-21T05:00:00Z"), outcome: "succeeded" },
                lastSuccessAt: new Date("2026-04-21T05:00:00Z"),
                nextRefreshAt: new Date("2026-04-21T12:30:05Z"),
                nextRefreshReason: "to rotate it",
            };
            fakes.refreshStatus.read.mockResolvedValue({ "daily-thread": refreshStatus });
            fakes.livePosts.handovers.mockResolvedValue({ "daily-thread": { newPostId: "t3_daily" } });

            await expect(getThreadStatuses([DAILY_CONFIG], fakes.ports)).resolves.toStrictEqual({
                threads: [
                    {
                        kind: "readable",
                        configName: "daily-thread",
                        lifecycle: "running",
                        sunset: false,
                        oneOff: false,
                        hasDueTime: true,
                        pin: { kind: "none" },
                        livePost: {
                            kind: "readable",
                            id: "t3_daily",
                            title: "Post t3_daily",
                            slot: 2,
                            createdAt: new Date("2026-04-21T05:00:00Z"),
                            comments: 0,
                            commentCap: COMMENT_CAP,
                        },
                        ownText: undefined,
                        refreshStatus,
                        handover: { newPostId: "t3_daily" },
                        attention: [{ kind: "check", finding: { kind: "unfinished handover" } }],
                    },
                ],
                hourlyCheck: { scheduled: true, runs: undefined },
            });
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );

    it(
        "puts those needing attention first, the other running ones in refresh order, then the paused ones",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const configs = [LOOSE_CONFIG, DISABLED_CONFIG, DAILY_CONFIG, STICKY_CONFIG];
            const fakes = statusWorld(configs, { "daily-thread": "t3_daily", "sticky-thread": "t3_sticky" });

            const statuses = await getThreadStatuses(configs, fakes.ports);

            // The loose thread has no live post, and no refresh of it is due soon.
            expect(statuses.threads.map((status): string => status.configName)).toStrictEqual([
                "loose-thread",
                "sticky-thread",
                "daily-thread",
                "disabled-thread",
            ]);
        },
    );

    it(
        "shows a live post that cannot be read, and that its thread config needs attention",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            freezeTime("2026-04-21T10:00:00Z");
            const errorSpy = silenceConsole("error");
            const fakes = statusWorld([DAILY_CONFIG], { "daily-thread": "t3_gone" });

            const [status] = (await getThreadStatuses([DAILY_CONFIG], fakes.ports)).threads;

            expect(status?.kind === "readable" ? status.livePost : undefined).toStrictEqual({
                kind: "unreadable",
                postId: "t3_gone",
            });
            expect(status?.kind === "readable" ? status.attention : undefined).toStrictEqual([
                { kind: "postUnreadable" },
            ]);
            expect(errorSpy.mock.calls).toStrictEqual([
                [
                    "The status could not read live post t3_gone of thread config daily-thread:",
                    new Error("no post t3_gone"),
                ],
            ]);
        },
    );

    it(
        "shows a thread config whose last refresh failed as needing attention",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const fakes = statusWorld([DAILY_CONFIG], { "daily-thread": "t3_daily" });
            fakes.refreshStatus.read.mockResolvedValue({
                "daily-thread": {
                    ...NO_REFRESH_STATUS,
                    lastRefresh: { at: new Date("2026-04-21T09:50:00Z"), outcome: "failed", failure: "Reddit is down" },
                    nextRefreshAt: new Date("2026-04-21T12:30:05Z"),
                },
            });

            const [status] = (await getThreadStatuses([DAILY_CONFIG], fakes.ports)).threads;

            expect(status?.kind === "readable" ? status.attention : undefined).toStrictEqual([{ kind: "failed" }]);
        },
    );

    it(
        "reads each thread config's own pending refreshes when looking for a stuck one",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const fakes = statusWorld([DAILY_CONFIG, STICKY_CONFIG], {
                "daily-thread": "t3_daily",
                "sticky-thread": "t3_sticky",
            });
            fakes.refreshJobs.pending.mockResolvedValue([
                { configName: "sticky-thread", runAt: new Date("2026-04-21T09:00:05Z") },
                { configName: "daily-thread", runAt: new Date("2026-04-21T12:30:05Z") },
            ]);

            const statuses = await getThreadStatuses([DAILY_CONFIG, STICKY_CONFIG], fakes.ports);

            expect(
                statuses.threads.map((status): readonly [string, number] => [
                    status.configName,
                    status.kind === "readable" ? status.attention.length : -1,
                ]),
            ).toStrictEqual([
                ["sticky-thread", 1],
                ["daily-thread", 0],
            ]);
        },
    );

    it(
        "shows a thread config whose status cannot be read as such, without hiding the others",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeTime("2026-04-21T10:00:00Z");
            const errorSpy = silenceConsole("error");
            const failure = new Error("Redis is down");
            const fakes = statusWorld([DAILY_CONFIG, STICKY_CONFIG], {
                "daily-thread": "t3_daily",
                "sticky-thread": "t3_sticky",
            });
            fakes.appliedThreadConfigs.matches.mockImplementation(
                async (config: ThreadConfig): Promise<boolean> =>
                    await (config.name === "daily-thread" ? Promise.reject(failure) : Promise.resolve(true)),
            );

            const statuses = await getThreadStatuses([DAILY_CONFIG, STICKY_CONFIG], fakes.ports);

            expect(statuses.threads.map((status): string => `${status.configName}:${status.kind}`)).toStrictEqual([
                "daily-thread:unreadable",
                "sticky-thread:readable",
            ]);
            expect(errorSpy.mock.calls).toStrictEqual([
                ["The status could not read thread config daily-thread:", failure],
            ]);
        },
    );

    it(
        "reads a thread config named like an object property as having no records",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const config: ThreadConfig = { ...LOOSE_CONFIG, name: "constructor" };
            const fakes = statusWorld([config], {});

            const [status] = (await getThreadStatuses([config], fakes.ports)).threads;

            expect(
                status?.kind === "readable" ? [status.livePost, status.refreshStatus, status.handover] : undefined,
            ).toStrictEqual([{ kind: "none" }, NO_REFRESH_STATUS, undefined]);
        },
    );

    it("shows a paused thread's own text, never needing attention", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime("2026-04-21T10:00:00Z");
        const paused: ThreadConfig = { ...DAILY_CONFIG, enabled: false };
        const fakes = statusWorld([paused], { "daily-thread": "t3_daily" });
        await fakes.livePosts.setOwnText("t3_daily", OWN_TEXT);
        fakes.appliedThreadConfigs.matches.mockResolvedValue(false);

        const [status] = (await getThreadStatuses([paused], fakes.ports)).threads;

        expect(status).toMatchObject({ lifecycle: "paused", ownText: OWN_TEXT, attention: [] });
    });

    it("says when the hourly refresh check is not scheduled", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = statusWorld([], {});
        fakes.refreshJobs.hasHourlyCheck.mockResolvedValue(false);

        await expect(getThreadStatuses([], fakes.ports)).resolves.toStrictEqual({
            threads: [],
            hourlyCheck: { scheduled: false, runs: undefined },
        });
    });
});
