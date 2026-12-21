import { describe, expect, it } from "vitest";
import { OWN_TEXT_ENTRY, REPLACE_ENTRY, THREAD_ENTRY } from "../../../../tests/support/changeFixtures.js";
import type { ThreadEntry } from "../../../changes/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LivePostView } from "../../../rotation/index.js";
import type { OwnTextRecord } from "../../../rotation/views.js";
import {
    deletedToast,
    describeConflict,
    describeLivePost,
    describeMergedConflict,
    describeOwnText,
    describeThreadLine,
    deletedNotice,
    keptOwnTextToast,
    keptToast,
    noLivePostNotice,
    repeatedToast,
    rotatedNotice,
    tooLongHelp,
    notModeratorToast,
    ownTextToast,
    rotatingToast,
    savedToast,
} from "./threadText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CHANGED: ThreadEntry = {
    ...THREAD_ENTRY,
    fields: [
        { field: "title", before: "Old", after: "New" },
        { field: "maxComments", before: "500", after: "600" },
    ],
};
/** A pin moved into slot 1, saved with a pause or a resume. */
const PIN_TO_SLOT_1 = { field: "slot", before: undefined, after: "1" };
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
const ENDED: ThreadConfig = { ...RUNNING, name: "budget", enabled: false, ended: true };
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
            savedToast({ ...CHANGED, action: "paused", configName: "wc-01", fields: [] }, false),
            "Paused wc-01. Its live post stays pinned and open.",
        ],
        [
            savedToast({ ...CHANGED, action: "resumed", configName: "wc-01", fields: [] }, true),
            "Resumed wc-01. Its live post updates in a few seconds.",
        ],
        [
            savedToast({ ...CHANGED, action: "paused", configName: "wc-01", fields: [PIN_TO_SLOT_1] }, false),
            "Paused wc-01, and saved its pin for when it resumes. Its live post stays pinned and open.",
        ],
        [
            savedToast({ ...CHANGED, action: "resumed", configName: "wc-01", fields: [PIN_TO_SLOT_1] }, true),
            "Resumed wc-01, and changed its pin. Its live post updates in a few seconds.",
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
        [
            keptOwnTextToast({
                ...CHANGED,
                fields: [{ field: "body", before: "4 characters", after: "9 characters" }],
            }),
            "Saved regular-mt: body. Its live post keeps its own text until it rotates.",
        ],
        [repeatedToast("regular-mt"), "Saved regular-mt."],
        [deletedNotice("regular-mt"), "regular-mt was deleted since this form was opened."],
        [noLivePostNotice("regular-mt"), "regular-mt has no live post now."],
        [
            rotatedNotice("regular-mt"),
            "regular-mt's live post rotated since you opened this form. Your text is below for its new live post; save again to apply it.",
        ],
        [tooLongHelp(40_001, 40_000), "This is 40,001 characters; at most 40,000 fit."],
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

describe(describeMergedConflict, (): void => {
    const tail =
        "since you opened it. The form shows that change, with your own changes kept; save again to apply them.";

    it.for<readonly [string, Parameters<typeof describeMergedConflict>[0], string]>([
        [
            "a thread change",
            { ...CHANGED, moderator: "other_mod" },
            `u/other_mod changed regular-mt at 2026-11-15 10:02 UTC ${tail}`,
        ],
        ["no change kept", undefined, `Another moderator changed this thread ${tail}`],
    ])(
        "names who changed the thread, after %s, and that the form shows it",
        TEST_OPTIONS,
        ([, last, expected]): void => {
            expect.assertions(1);

            expect(describeMergedConflict(last)).toBe(expected);
        },
    );
});

describe("the lines that describe threads", (): void => {
    it.for<readonly [string, string]>([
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
        [describeLivePost(undefined, ENDED), "Ended. It has no live post; Save and start again publishes a new one."],
        [
            describeLivePost(LIVE_POST, ENDED),
            'Ended. Its live post is still being ended: it gets its final note and is unpinned and locked at its next refresh. Live post: "Weekly megathread 15 November", 312 of 500 comments.',
        ],
    ])("words %j", TEST_OPTIONS, ([actual, expected]: readonly [string, string]): void => {
        expect.assertions(1);

        expect(actual).toBe(expected);
    });
});
