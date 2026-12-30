import { describe, expect, it } from "vitest";
import type { ThreadConfig } from "../../configuration/index.js";
import type { BackupStatus, ThreadConfigsStatus } from "../../configuration/views.js";
import type { ReadableThreadStatus } from "../../rotation/views.js";
import { MAX_FIELD_TEXT } from "../shared/displayText.js";
import { describeRunning } from "../shared/runningCounts.js";
import { describeThreadConfigs } from "./statusText.js";
import { describeNextRefresh, describeOwnTextSet, describeThreadLivePost } from "./threadStatusText.js";

// The status's wording for the thread configs, paused threads and own text.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-11-15T10:00:00Z");
const RUNNING: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "B" };
const PAUSED: ThreadConfig = { ...RUNNING, name: "b", enabled: false };

const STATUS: ReadableThreadStatus = {
    kind: "readable",
    configName: "wc-01",
    lifecycle: "paused",
    sunset: false,
    oneOff: false,
    hasDueTime: true,
    pin: { kind: "slot", slot: 3 },
    livePost: {
        kind: "readable",
        id: "t3_wc",
        title: "World Cup",
        slot: 3,
        createdAt: new Date("2026-11-14T10:00:00Z"),
        comments: 12,
        commentCap: 100,
    },
    ownText: undefined,
    refreshStatus: {
        lastRefresh: undefined,
        lastSuccessAt: undefined,
        nextRefreshAt: new Date("2026-11-15T12:30:05Z"),
        nextRefreshReason: "to rotate it",
    },
    handover: undefined,
    attention: [],
};

function readable(configs: readonly ThreadConfig[], backup: BackupStatus): ThreadConfigsStatus {
    return { list: { kind: "readable", configs }, problems: [], backup };
}

describe(describeRunning, (): void => {
    it.for<readonly [string, readonly ThreadConfig[], string]>([
        ["none", [], "0 of 10 running."],
        ["running and paused threads", [RUNNING, { ...RUNNING, name: "c" }, PAUSED], "2 of 10 running, 1 paused."],
        [
            "more than ten running",
            Array.from({ length: 12 }, (_unused: unknown, index: number): ThreadConfig => ({
                ...RUNNING,
                name: `t${String(index)}`,
            })),
            "12 running; at most 10 can run. Pause or delete 2.",
        ],
    ])("counts %s", TEST_OPTIONS, ([, configs, expected]): void => {
        expect.assertions(1);

        expect(describeRunning(configs)).toBe(expected);
    });
});

describe(describeThreadConfigs, (): void => {
    it.for<readonly [string, ThreadConfigsStatus, string]>([
        [
            "a backup page holding the list",
            readable([RUNNING, PAUSED], { kind: "current", savedAt: new Date("2026-11-15T09:02:00Z") }),
            "1 of 10 running, 1 paused.\nBackup page: up to date, saved 2026-11-15 09:02 UTC (58 minutes ago).",
        ],
        [
            "a backup page whose write keeps failing",
            readable([RUNNING], { kind: "behind", failedAt: new Date("2026-11-15T09:02:00Z") }),
            "1 of 10 running.\nBackup page: the last write failed at 2026-11-15 09:02 UTC (58 minutes ago); the hourly check retries it.",
        ],
        [
            "a backup page not yet written since the latest change",
            readable([RUNNING], { kind: "behind", failedAt: undefined }),
            "1 of 10 running.\nBackup page: behind the latest change; the hourly check writes it.",
        ],
        [
            "the list's problems",
            {
                ...readable([RUNNING], { kind: "current", savedAt: undefined }),
                problems: [{ kind: "tooManyPinned", count: 7 }],
            },
            "1 of 10 running.\n7 threads are pinned, but Reddit holds at most 6 highlights.\nBackup page: up to date.",
        ],
        [
            "a list that cannot be read",
            {
                list: { kind: "unreadable", reason: "not JSON" },
                problems: [],
                backup: { kind: "saved", savedAt: new Date("2026-11-15T09:02:00Z") },
            },
            "The stored thread configs cannot be read, so refreshes have stopped. Open Sticky Manager threads and restore the latest backup with Import.\nBackup page: last saved 2026-11-15 09:02 UTC (58 minutes ago).",
        ],
        [
            "no list, and a backup page never written",
            { list: { kind: "absent" }, problems: [], backup: { kind: "saved", savedAt: undefined } },
            "0 of 10 running.\nBackup page: never written.",
        ],
    ])("words %s", TEST_OPTIONS, ([, status, expected]): void => {
        expect.assertions(1);

        expect(describeThreadConfigs(status, NOW)).toBe(expected);
    });

    it("cuts each long problem, and keeps every line", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const errors = "e".repeat(MAX_FIELD_TEXT);
        const status: ThreadConfigsStatus = {
            ...readable([RUNNING], { kind: "current", savedAt: undefined }),
            problems: [
                { kind: "config", problem: { kind: "invalidSchema", errors } },
                { kind: "config", problem: { kind: "invalidSchema", errors } },
            ],
        };
        const cutProblem = `The thread configs are invalid: ${"e".repeat(MAX_FIELD_TEXT - "The thread configs are invalid: ".length - 1)}…`;

        expect(describeThreadConfigs(status, NOW)).toBe(
            `1 of 10 running.\n${cutProblem}\n${cutProblem}\nBackup page: up to date.`,
        );
    });
});

describe("a paused thread in the status", (): void => {
    it("says its live post stays as it is, and that nothing refreshes it", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(describeThreadLivePost(STATUS, NOW)).toBe(
            "World Cup (t3_wc), pinned in slot 3, posted 2026-11-14 10:00 UTC (1 day ago) (paused: it stays as it is until the thread resumes)",
        );
        expect(describeThreadLivePost({ ...STATUS, livePost: { kind: "none" } }, NOW)).toBe(
            "None: one is published when the thread resumes.",
        );
        expect(describeNextRefresh(STATUS, NOW)).toBe("None: it is paused");
    });

    it("shows a recorded ending and its retry while paused", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const interrupted: ReadableThreadStatus = {
            ...STATUS,
            endingPostId: "t3_wc",
            refreshStatus: { ...STATUS.refreshStatus, nextRefreshReason: "to retry it after a failure" },
        };

        expect(describeThreadLivePost(interrupted, NOW)).toContain("the next refresh finishes its ending");
        expect(describeNextRefresh(interrupted, NOW)).toBe(
            "2026-11-15 12:30 UTC (in 3 hours), to retry it after a failure",
        );
        expect(
            describeNextRefresh(
                { ...interrupted, refreshStatus: { ...STATUS.refreshStatus, nextRefreshAt: undefined } },
                NOW,
            ),
        ).toBe("None scheduled");
    });

    it("words a running thread's live post as before", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeThreadLivePost({ ...STATUS, lifecycle: "running" }, NOW)).toBe(
            "World Cup (t3_wc), pinned in slot 3, posted 2026-11-14 10:00 UTC (1 day ago)",
        );
    });
});

describe(describeOwnTextSet, (): void => {
    it("names who set the own text, and when", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            describeOwnTextSet(
                { configName: "wc-01", moderator: "mod_user", at: new Date("2026-11-14T10:02:00Z") },
                NOW,
            ),
        ).toBe("Set by u/mod_user 2026-11-14 10:02 UTC (24 hours ago); refreshes keep it until the post rotates.");
    });
});

describe("recovery in the next refresh field", (): void => {
    it("shows automatic recovery instead of a stale time or pause", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const next = (attention: ReadableThreadStatus["attention"]): string =>
            describeNextRefresh({ ...STATUS, attention }, NOW);

        expect(next([{ kind: "resumeHandover" }])).toContain("handover");
        expect(next([{ kind: "reviewWrite" }])).toContain("Check Reddit");
        expect(next([{ kind: "missingHold", until: NOW }])).toContain("missing");
        expect(next([{ kind: "expiredHold" }])).toContain("expired");
    });
});
