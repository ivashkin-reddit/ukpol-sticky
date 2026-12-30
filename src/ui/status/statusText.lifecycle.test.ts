import { describe, expect, it } from "vitest";
import type { ThreadConfig } from "../../configuration/index.js";
import type { ReadableThreadStatus } from "../../rotation/views.js";
import { describeRunning } from "../shared/runningCounts.js";
import { describeSummary } from "./statusText.js";
import { describeNextRefresh, describeThreadLivePost } from "./threadStatusText.js";

// The status's wording of ended and one-off threads.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-04-21T10:00:00Z");
const RUNNING: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 500, body: "Body" };
const PAUSED: ThreadConfig = { ...RUNNING, name: "b", enabled: false };
const ENDED: ThreadConfig = { ...RUNNING, name: "c", enabled: false, ended: true };

const HEALTHY: ReadableThreadStatus = {
    kind: "readable",
    configName: "a",
    lifecycle: "running",
    sunset: false,
    oneOff: false,
    hasDueTime: false,
    pin: { kind: "none" },
    livePost: { kind: "none" },
    refreshStatus: {
        lastRefresh: undefined,
        lastSuccessAt: undefined,
        nextRefreshAt: undefined,
        nextRefreshReason: undefined,
    },
    ownText: undefined,
    handover: undefined,
    attention: [],
};

describe("the status's counts with ended threads", (): void => {
    it("counts ended threads apart from paused ones", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(describeRunning([RUNNING, PAUSED, ENDED, { ...ENDED, name: "d" }])).toBe(
            "1 of 10 running, 1 paused, 2 ended.",
        );
        expect(describeRunning([RUNNING, PAUSED])).toBe("1 of 10 running, 1 paused.");
    });

    it("counts ended threads in the summary, those needing attention among those", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const paused: ReadableThreadStatus = { ...HEALTHY, configName: "b", lifecycle: "paused" };
        const ended: ReadableThreadStatus = { ...HEALTHY, configName: "c", lifecycle: "ended" };
        const threads = [HEALTHY, paused, ended, { ...ended, configName: "d" }];
        const unfinished: ReadableThreadStatus = {
            ...ended,
            attention: [{ kind: "check", finding: { kind: "unfinished ending" } }],
        };

        expect(describeSummary({ threads, hourlyCheck: { scheduled: true, runs: undefined } })).toBe(
            "4 managed threads: 1 running, 0 need attention, 1 paused, 2 ended.",
        );
        expect(
            describeSummary({ threads: [HEALTHY, unfinished], hourlyCheck: { scheduled: true, runs: undefined } }),
        ).toBe("2 managed threads: 1 running, 1 needs attention.");
    });
});

describe("the status's next refresh and live post of ended and one-off threads", (): void => {
    it("says an ended thread has no next refresh, and when only a cap ends a one-off one", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(describeNextRefresh({ ...HEALTHY, lifecycle: "ended" }, NOW)).toBe("None: it has ended");
        expect(describeNextRefresh({ ...HEALTHY, oneOff: true }, NOW)).toBe("None: only its comment cap ends it");
    });

    it("says an ended thread has no live post, or one whose ending is unfinished", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const unfinished: ReadableThreadStatus = {
            ...HEALTHY,
            lifecycle: "ended",
            livePost: { kind: "unreadable", postId: "t3_live" },
        };

        expect(describeThreadLivePost({ ...HEALTHY, lifecycle: "ended" }, NOW)).toBe("None: it has ended.");
        expect(describeThreadLivePost(unfinished, NOW)).toBe(
            "Could not read t3_live from Reddit. (ended: the next refresh finishes its ending)",
        );
    });
});
