import { describe, expect, it } from "vitest";
import type { Pin } from "../../configuration/index.js";
import type { AttentionReason, LivePostStatus, ReadableThreadStatus, ThreadStatuses } from "../../rotation/views.js";
import { cut, formatTime, MAX_FIELD_TEXT } from "../shared/displayText.js";
import { describeShownStatus, describeSummary } from "./statusText.js";
import {
    describeAttention,
    describeComments,
    describeLastRefresh,
    describeLivePost,
    describeNextRefresh,
} from "./threadStatusText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-04-21T10:00:00Z");

const SLOT_1: Pin = { kind: "slot", slot: 1 };

const HEALTHY: ReadableThreadStatus = {
    kind: "readable",
    configName: "daily-thread",
    lifecycle: "running",
    sunset: false,
    oneOff: false,
    hasDueTime: true,
    pin: { kind: "slot", slot: 1 },
    livePost: {
        kind: "readable",
        id: "t3_daily",
        title: "Daily thread",
        slot: 1,
        createdAt: new Date("2026-04-21T05:00:00Z"),
        comments: 12,
        commentCap: 100,
    },
    refreshStatus: {
        lastRefresh: { at: new Date("2026-04-21T05:00:00Z"), outcome: "succeeded" },
        lastSuccessAt: new Date("2026-04-21T05:00:00Z"),
        nextRefreshAt: new Date("2026-04-21T12:30:05Z"),
        nextRefreshReason: "to rotate it",
    },
    ownText: undefined,
    handover: undefined,
    attention: [],
};

const FAILING: ReadableThreadStatus = {
    ...HEALTHY,
    configName: "loose-thread",
    attention: [{ kind: "failed" }, { kind: "check", finding: { kind: "no live post" } }],
};

const NO_NEXT_REFRESH: ReadableThreadStatus["refreshStatus"] = {
    ...HEALTHY.refreshStatus,
    nextRefreshAt: undefined,
    nextRefreshReason: undefined,
};

describe(formatTime, (): void => {
    it.for<readonly [string, string]>([
        ["2026-04-21T12:30:05Z", "2026-04-21 12:30 UTC (in 3 hours)"],
        ["2026-04-21T10:05:05Z", "2026-04-21 10:05 UTC (in 5 minutes)"],
        ["2026-04-21T09:08:00Z", "2026-04-21 09:08 UTC (52 minutes ago)"],
    ])("words %s as %s at 10:00", TEST_OPTIONS, ([at, text]: readonly [string, string]): void => {
        expect.assertions(1);

        expect(formatTime(new Date(at), NOW)).toBe(text);
    });
});

describe(cut, (): void => {
    it("keeps text of 500 characters, and cuts longer text to 500 ending in an ellipsis", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(cut("x".repeat(500))).toBe("x".repeat(500));
        expect(cut("x".repeat(600))).toBe(`${"x".repeat(499)}…`);
    });
});

describe(describeNextRefresh, (): void => {
    it("gives the time and why", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeNextRefresh(HEALTHY, NOW)).toBe("2026-04-21 12:30 UTC (in 3 hours), to rotate it");
    });

    it("gives the time alone for a record from before reasons were kept", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            describeNextRefresh(
                { ...HEALTHY, refreshStatus: { ...HEALTHY.refreshStatus, nextRefreshReason: undefined } },
                NOW,
            ),
        ).toBe("2026-04-21 12:30 UTC (in 3 hours)");
    });

    it("says a thread config with no schedule rotates only at its comment cap", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeNextRefresh({ ...HEALTHY, hasDueTime: false, refreshStatus: NO_NEXT_REFRESH }, NOW)).toBe(
            "None: only its comment cap rotates it",
        );
    });

    it("says when a thread config with a schedule has no refresh recorded", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeNextRefresh({ ...HEALTHY, refreshStatus: NO_NEXT_REFRESH }, NOW)).toBe("None scheduled");
    });
});

describe(describeLastRefresh, (): void => {
    it("words none, a success and a failure", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const at = new Date("2026-04-21T09:50:00Z");

        expect(describeLastRefresh(undefined, NOW)).toBe("None yet");
        expect(describeLastRefresh({ at, outcome: "succeeded" }, NOW)).toBe(
            "Succeeded 2026-04-21 09:50 UTC (10 minutes ago)",
        );
        expect(describeLastRefresh({ at, outcome: "failed", failure: "Reddit is down" }, NOW)).toBe(
            "Failed 2026-04-21 09:50 UTC (10 minutes ago): Reddit is down",
        );
    });

    it("cuts a long failure, which the log has whole", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const at = new Date("2026-04-21T09:50:00Z");

        expect(describeLastRefresh({ at, outcome: "failed", failure: "x".repeat(MAX_FIELD_TEXT + 1) }, NOW)).toBe(
            `Failed 2026-04-21 09:50 UTC (10 minutes ago): ${"x".repeat(MAX_FIELD_TEXT - 1)}…`,
        );
    });
});

const READABLE_POST: Extract<LivePostStatus, Readonly<{ kind: "readable" }>> = {
    kind: "readable",
    id: "t3_daily",
    title: "Daily thread",
    slot: 1,
    createdAt: new Date("2026-04-21T05:00:00Z"),
    comments: 12,
    commentCap: 100,
};

describe(describeLivePost, (): void => {
    it("words a live post, none, and one Reddit could not give", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(describeLivePost(HEALTHY.livePost, SLOT_1, NOW)).toBe(
            "Daily thread (t3_daily), pinned in slot 1 (old.reddit sticky), posted 2026-04-21 05:00 UTC (5 hours ago)",
        );
        expect(describeLivePost({ kind: "none" }, SLOT_1, NOW)).toBe("None: a refresh publishes one.");
        expect(describeLivePost({ kind: "unreadable", postId: "t3_gone" }, SLOT_1, NOW)).toBe(
            "Could not read t3_gone from Reddit.",
        );
    });

    it.for<readonly [number | undefined, Pin, string]>([
        [2, { kind: "slot", slot: 2 }, "pinned in slot 2 (old.reddit sticky)"],
        [3, { kind: "slot", slot: 3 }, "pinned in slot 3"],
        [3, { kind: "keepSlot" }, "pinned in slot 3"],
        [3, { kind: "none" }, "pinned in slot 3"],
        [3, SLOT_1, "pinned in slot 3; set to slot 1, it returns at its next rotation"],
        [undefined, SLOT_1, "not pinned; set to slot 1, it is pinned at its next rotation"],
        [undefined, { kind: "keepSlot" }, "not pinned; it is pinned again at its next rotation"],
        [undefined, { kind: "none" }, "not pinned"],
    ])(
        "words a live post in slot %s with the pin %o",
        TEST_OPTIONS,
        ([slot, pin, where]: readonly [number | undefined, Pin, string]): void => {
            expect.assertions(1);

            expect(describeLivePost({ ...READABLE_POST, slot }, pin, NOW)).toBe(
                `Daily thread (t3_daily), ${where}, posted 2026-04-21 05:00 UTC (5 hours ago)`,
            );
        },
    );
});

describe(describeComments, (): void => {
    it("counts comments against the cap, alone with no cap stored, or as unknown", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const livePost = {
            kind: "readable",
            id: "t3_daily",
            title: "Daily thread",
            slot: undefined,
            createdAt: new Date("2026-04-21T05:00:00Z"),
            comments: 412,
            commentCap: 1000,
        } as const;

        expect(describeComments(livePost)).toBe("412 of 1000");
        expect(describeComments({ ...livePost, commentCap: undefined })).toBe("412");
        expect(describeComments({ kind: "unreadable", postId: "t3_gone" })).toBe("Unknown");
    });
});

describe(describeAttention, (): void => {
    it("words each reason with what happens next", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const reasons: readonly AttentionReason[] = [
            { kind: "failed" },
            { kind: "check", finding: { kind: "stuck", stuckAt: new Date("2026-04-21T09:00:05Z") } },
            { kind: "check", finding: { kind: "missing" } },
            { kind: "check", finding: { kind: "unapplied" } },
            { kind: "check", finding: { kind: "no live post" } },
            { kind: "check", finding: { kind: "unfinished handover" } },
            { kind: "check", finding: { kind: "unfinished ending" } },
            { kind: "postUnreadable" },
        ];

        expect(reasons.map(describeAttention)).toStrictEqual([
            "Its last refresh failed. Check Next refresh for the retry.",
            "Its refresh due at 2026-04-21 09:00 UTC has not run; the refresh check replaces it within the hour.",
            "No refresh of it is pending; the refresh check requests one within the hour.",
            "Its saved thread config has not been applied; the refresh check requests a refresh within the hour.",
            "It has no live post; the refresh check requests a refresh within the hour.",
            "Its handover is unfinished and no retry is pending; the refresh check requests a refresh within the hour.",
            "Its ending is unfinished and no retry is pending; the refresh check requests a refresh within the hour.",
            "Its live post could not be read from Reddit.",
        ]);
    });
});

describe(describeSummary, (): void => {
    it("counts managed threads running, needing attention and paused", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const statuses: ThreadStatuses = {
            threads: [FAILING, HEALTHY],
            hourlyCheck: { scheduled: true, runs: undefined },
        };
        const paused: ReadableThreadStatus = { ...HEALTHY, configName: "wc-01", lifecycle: "paused" };

        expect(describeSummary(statuses)).toBe("2 managed threads: 1 running, 1 needs attention.");
        expect(describeSummary({ ...statuses, threads: [FAILING, HEALTHY, paused] })).toBe(
            "3 managed threads: 1 running, 1 needs attention, 1 paused.",
        );
        // The hourly refresh check has a field of its own.
        expect(describeSummary({ ...statuses, hourlyCheck: { scheduled: false, runs: undefined } })).toBe(
            "2 managed threads: 1 running, 1 needs attention.",
        );
    });
});

describe(describeShownStatus, (): void => {
    it("names who saw it, the counts, and each reason for attention", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(
            describeShownStatus("mod_user", {
                threads: [FAILING, { kind: "unreadable", configName: "weekly-thread" }, HEALTHY],
                hourlyCheck: { scheduled: true, runs: undefined },
            }),
        ).toBe(
            "Showed the status to u/mod_user: 3 thread configs, 2 need attention (loose-thread: its last refresh failed, it has no live post; weekly-thread: its status could not be read).",
        );
        expect(
            describeShownStatus("mod_user", { threads: [HEALTHY], hourlyCheck: { scheduled: true, runs: undefined } }),
        ).toBe("Showed the status to u/mod_user: 1 thread config, 0 need attention.");
        expect(describeShownStatus("mod_user", undefined)).toBe(
            "Showed the status to u/mod_user: the stored thread configs cannot be read.",
        );
    });

    it("names an unfinished ending as the reason for attention", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const ending: ReadableThreadStatus = {
            ...FAILING,
            attention: [{ kind: "check", finding: { kind: "unfinished ending" } }],
        };

        expect(
            describeShownStatus("mod_user", { threads: [ending], hourlyCheck: { scheduled: true, runs: undefined } }),
        ).toBe(
            "Showed the status to u/mod_user: 1 thread config, 1 needs attention (loose-thread: its ending is unfinished).",
        );
    });
});
