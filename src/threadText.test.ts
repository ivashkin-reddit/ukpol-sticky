import { describe, expect, it } from "vitest";
import { OWN_TEXT_ENTRY, REPLACE_ENTRY, THREAD_ENTRY } from "../tests/support/changeFixtures.js";
import type { ThreadEntry } from "./changes/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import type { LivePostView, OwnTextRecord } from "./rotation/index.js";
import {
    deletedToast,
    describeConflict,
    describeImportSummary,
    describeLivePost,
    describeOwnText,
    describeRunning,
    describeThreadLine,
    importedToast,
    keptToast,
    notModeratorToast,
    ownTextToast,
    rotatingToast,
    savedToast,
} from "./threadText.js";
import type { SummarisedImport } from "./threadText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CHANGED: ThreadEntry = {
    ...THREAD_ENTRY,
    fields: [
        { field: "title", before: "Old", after: "New" },
        { field: "maxComments", before: "500", after: "600" },
    ],
};
const RUNNING: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    frequency: "sundays",
    postTime: "16:00",
    slot: 1,
    sticky: true,
    maxComments: 500,
    body: "Body",
};
const PAUSED: ThreadConfig = { ...RUNNING, name: "wc-01", enabled: false };
const OWN_TEXT: OwnTextRecord = {
    configName: "regular-mt",
    moderator: "mod_user",
    at: new Date("2026-11-14T10:02:00Z"),
};
const LIVE_POST: LivePostView = {
    postId: "t3_live",
    title: "Weekly megathread 15 November",
    body: "Body",
    numberOfComments: 312,
    ownText: undefined,
};

describe("the threads forms' toasts", (): void => {
    it.for<readonly [string, string]>([
        [savedToast(CHANGED, true), "Saved regular-mt: title, comment cap. Its live post updates in a few seconds."],
        [savedToast(CHANGED, false), "Saved regular-mt: title, comment cap. It applies when the thread resumes."],
        [
            savedToast({ ...CHANGED, action: "paused", configName: "wc-01" }, false),
            "Paused wc-01. Its live post stays pinned and open.",
        ],
        [
            savedToast({ ...CHANGED, action: "resumed", configName: "wc-01" }, true),
            "Resumed wc-01. Its live post updates in a few seconds.",
        ],
        [
            savedToast({ ...CHANGED, action: "added" }, true),
            "Added regular-mt; its first live post appears in a few seconds.",
        ],
        [savedToast({ ...CHANGED, action: "added", configName: "wc-12" }, false), "Added wc-12, paused."],
        [
            savedToast({ ...CHANGED, action: "deleted" }, false),
            "Deleted regular-mt. Its live post stays pinned and open.",
        ],
        [deletedToast("regular-mt"), "Deleted regular-mt. Its live post stays pinned and open."],
        [keptToast("regular-mt"), "Kept regular-mt."],
        [rotatingToast("regular-mt"), "regular-mt is rotating. Save again in a moment."],
        [
            ownTextToast("regular-mt"),
            "Set the text of regular-mt's live post. Refreshes keep it until the next rotation.",
        ],
        [notModeratorToast("testsub"), "Only moderators of r/testsub can manage threads with Sticky Manager."],
        [importedToast(REPLACE_ENTRY), "Imported thread configs: added 1, changed 1, deleted 1, paused 1, resumed 1."],
        [
            importedToast({ ...REPLACE_ENTRY, added: [], changed: [], deleted: [], paused: [], resumed: [] }),
            "Imported thread configs: nothing changed.",
        ],
    ])("words %j", TEST_OPTIONS, ([actual, expected]: readonly [string, string]): void => {
        expect.assertions(1);

        expect(actual).toBe(expected);
    });
});

describe(describeConflict, (): void => {
    const tail = "since you opened it. Your values are below; save again to apply them.";

    it.for<readonly [string, Parameters<typeof describeConflict>[0], string]>([
        [
            "a thread change",
            { ...CHANGED, moderator: "other_mod" },
            `u/other_mod changed regular-mt at 2026-11-15 10:02 UTC ${tail}`,
        ],
        [
            "own text",
            OWN_TEXT_ENTRY,
            `u/mod_user set the text of regular-mt's live post at 2026-11-15 13:00 UTC ${tail}`,
        ],
        ["an import", REPLACE_ENTRY, `u/other_mod imported thread configs at 2026-11-15 11:00 UTC ${tail}`],
        [
            "a restore",
            { ...REPLACE_ENTRY, source: "restore", moderator: undefined },
            `Sticky Manager restored the thread configs at 2026-11-15 11:00 UTC ${tail}`,
        ],
        ["no change kept", undefined, `Another moderator changed this thread ${tail}`],
    ])("names who changed the thread, after %s", TEST_OPTIONS, ([, lastChange, expected]): void => {
        expect.assertions(1);

        expect(describeConflict(lastChange)).toBe(expected);
    });
});

const NO_DIFF = { added: [], changed: [], deleted: [], paused: [], resumed: [] };
const SUMMARY: SummarisedImport = {
    kind: "summary",
    configs: [RUNNING, { ...PAUSED, name: "wc-12" }, { ...RUNNING, name: "new-mt", slot: 2 }],
    diff: {
        added: ["wc-12", "new-mt"],
        changed: ["regular-mt"],
        deleted: ["wc-03"],
        paused: ["wc-01"],
        resumed: ["wc-02"],
    },
    changedFields: [{ configName: "regular-mt", fields: ["title", "maxComments"] }],
    problems: [],
    listFingerprint: "0123456789abcdef",
    textFingerprint: "fedcba9876543210",
    replacesUnreadable: false,
};

describe(describeImportSummary, (): void => {
    it.for<readonly [string, SummarisedImport, string]>([
        [
            "each thread by name, in the order added, changed, deleted, paused, resumed",
            SUMMARY,
            [
                "Adds wc-12, paused.",
                "Adds new-mt, running: publishes a new live post.",
                "Changes regular-mt: title, comment cap.",
                "Deletes wc-03: its live post stays pinned and open.",
                "Pauses wc-01: its live post stays pinned and open.",
                "Resumes wc-02.",
            ].join("\n"),
        ],
        [
            "an unreadable list replaced, and what refuses the import",
            {
                ...SUMMARY,
                diff: { ...NO_DIFF, added: ["regular-mt"] },
                changedFields: [],
                problems: [{ kind: "tooManyRunning", count: 11 }],
                replacesUnreadable: true,
            },
            [
                "It replaces the stored thread configs, which can't be read.",
                "Adds regular-mt, running: publishes a new live post.",
                "It cannot be imported:",
                "11 managed threads would run. At most 10 managed threads can run at once.",
            ].join("\n"),
        ],
        ["nothing", { ...SUMMARY, diff: NO_DIFF, changedFields: [] }, "It changes nothing."],
    ])("words %s", TEST_OPTIONS, ([, summary, expected]): void => {
        expect.assertions(1);

        expect(describeImportSummary(summary)).toBe(expected);
    });
});

describe("the lines that describe threads", (): void => {
    it.for<readonly [string, string]>([
        [describeRunning([RUNNING, { ...RUNNING, name: "b" }, PAUSED]), "2 of 10 running."],
        [
            describeRunning(
                Array.from({ length: 12 }, (_unused: unknown, index: number): ThreadConfig => ({
                    ...RUNNING,
                    name: `t${String(index)}`,
                })),
            ),
            "12 running; at most 10 can run. Pause or delete 2.",
        ],
        [describeThreadLine(RUNNING), "regular-mt: running, Sundays 16:00 UTC, slot 1"],
        [
            describeThreadLine({ ...RUNNING, frequency: "daily", postTime: "12:30", slot: null }),
            "regular-mt: running, daily 12:30 UTC, keeps its slot",
        ],
        [
            describeThreadLine({ name: "cap-mt", enabled: true, title: "T", maxComments: 5, body: "B" }),
            "cap-mt: running, at its comment cap, not pinned",
        ],
        [describeThreadLine(PAUSED), "wc-01: paused"],
        [describeOwnText(OWN_TEXT), "has its own text (u/mod_user, 2026-11-14 10:02 UTC)"],
        [
            describeLivePost(LIVE_POST, RUNNING),
            'Running. Live post: "Weekly megathread 15 November", 312 of 500 comments.',
        ],
        [
            describeLivePost({ ...LIVE_POST, ownText: OWN_TEXT }, RUNNING),
            'Running. Live post: "Weekly megathread 15 November", 312 of 500 comments. It has its own text (u/mod_user, 2026-11-14 10:02 UTC).',
        ],
        [
            describeLivePost(undefined, RUNNING),
            "Running. It has no live post yet: one is published at its next refresh.",
        ],
        [
            describeLivePost(LIVE_POST, PAUSED),
            'Paused. Its live post stays pinned and open until it resumes. Live post: "Weekly megathread 15 November", 312 of 500 comments.',
        ],
        [describeLivePost(undefined, PAUSED), "Paused. It has no live post."],
    ])("words %j", TEST_OPTIONS, ([actual, expected]: readonly [string, string]): void => {
        expect.assertions(1);

        expect(actual).toBe(expected);
    });
});
