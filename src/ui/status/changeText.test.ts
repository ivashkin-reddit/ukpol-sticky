import { describe, expect, it } from "vitest";
import { MOVE_ENTRY, OWN_TEXT_ENTRY, REPLACE_ENTRY, THREAD_ENTRY } from "../../../tests/support/changeFixtures.js";
import type { Change, PinChange } from "../../changes/index.js";
import { describeChange, describeChanges } from "./changeText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const PINNED: PinChange = {
    kind: "pin",
    at: new Date("2026-11-11T22:31:00Z"),
    moderator: "mod_user",
    action: "pinned",
    post: { id: "t3_ama", title: "AMA with someone" },
    fromSlot: undefined,
    toSlot: 2,
    label: "Event",
    unpinned: undefined,
};

describe(describeChange, (): void => {
    it.for<readonly [string, PinChange, string]>([
        ["a pin", PINNED, 'u/mod_user pinned "AMA with someone" to slot 2 (Event).'],
        [
            "a pin that unpinned another post",
            { ...PINNED, toSlot: 1, label: "Megathread", unpinned: { id: "t3_f", title: "Probe 3" } },
            'u/mod_user pinned "AMA with someone" to slot 1 (Megathread); Reddit unpinned "Probe 3".',
        ],
        [
            "a move",
            { ...PINNED, action: "moved", fromSlot: 3, toSlot: 1, label: undefined },
            'u/mod_user moved "AMA with someone" from slot 3 to slot 1.',
        ],
        [
            "a new label",
            { ...PINNED, action: "relabelled", fromSlot: 2, label: "Announcement" },
            'u/mod_user changed the label of "AMA with someone" in slot 2 to Announcement.',
        ],
        [
            "a label removed",
            { ...PINNED, action: "relabelled", fromSlot: 2, label: undefined },
            'u/mod_user changed the label of "AMA with someone" in slot 2 to none.',
        ],
        [
            "an unpin",
            { ...PINNED, action: "unpinned", fromSlot: 2, toSlot: undefined, label: undefined },
            'u/mod_user unpinned "AMA with someone" from slot 2.',
        ],
    ])("words %s", TEST_OPTIONS, ([, change, words]: readonly [string, PinChange, string]): void => {
        expect.assertions(1);

        expect(describeChange(change)).toBe(`2026-11-11 22:31 UTC, ${words}`);
    });

    it("cuts a title over 80 characters", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeChange({ ...PINNED, post: { id: "t3_ama", title: "x".repeat(81) } })).toBe(
            `2026-11-11 22:31 UTC, u/mod_user pinned "${"x".repeat(79)}…" to slot 2 (Event).`,
        );
    });
});

describe("describeChange, for thread changes, replacements, the move and own text", (): void => {
    it.for<readonly [string, Change, string]>([
        [
            "a thread change, its fields in moderators' words",
            { ...THREAD_ENTRY, fields: [...THREAD_ENTRY.fields, { field: "maxComments", before: "1", after: "2" }] },
            "2026-11-15 10:02 UTC, u/mod_user changed thread config regular-mt: title, body, comment cap.",
        ],
        [
            "a pause",
            { ...THREAD_ENTRY, action: "paused", fields: [{ field: "enabled", before: "true", after: "false" }] },
            "2026-11-15 10:02 UTC, u/mod_user paused thread config regular-mt.",
        ],
        [
            "a deletion",
            { ...THREAD_ENTRY, action: "deleted", fields: [] },
            "2026-11-15 10:02 UTC, u/mod_user deleted thread config regular-mt.",
        ],
        [
            "an import",
            REPLACE_ENTRY,
            "2026-11-15 11:00 UTC, u/other_mod imported thread configs: added wc-01; changed regular-mt; deleted old-mt; paused quiet-mt; resumed back-mt.",
        ],
        [
            "an import that changed nothing",
            { ...REPLACE_ENTRY, added: [], changed: [], deleted: [], paused: [], resumed: [] },
            "2026-11-15 11:00 UTC, u/other_mod imported thread configs.",
        ],
        [
            "a restore",
            { ...REPLACE_ENTRY, source: "restore", moderator: undefined, added: ["a", "b"], changed: [], deleted: [] },
            "2026-11-15 11:00 UTC, Sticky Manager restored 2 thread configs from the backup page.",
        ],
        [
            "the config page's last revision",
            { ...REPLACE_ENTRY, source: "configPage", moderator: undefined, changed: [], deleted: [] },
            "2026-11-15 11:00 UTC, Sticky Manager applied stickymgr/config revision rev-7: added wc-01; paused quiet-mt; resumed back-mt.",
        ],
        [
            "the move",
            MOVE_ENTRY,
            "2026-11-15 12:00 UTC, Sticky Manager moved the thread configs from stickymgr/config to Sticky Manager threads.",
        ],
        [
            "own text",
            OWN_TEXT_ENTRY,
            '2026-11-15 13:00 UTC, u/mod_user set the text of regular-mt\'s live post "Regular megathread".',
        ],
    ])("words %s", TEST_OPTIONS, ([, change, words]: readonly [string, Change, string]): void => {
        expect.assertions(1);

        expect(describeChange(change)).toBe(words);
    });
});

describe(describeChanges, (): void => {
    it("says when there are none", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeChanges([])).toBe("No changes yet.");
    });

    it("says when the change history could not be read", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeChanges("unreadable")).toBe("Could not read the change history.");
    });

    it("puts each change on its own line, in the order given", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const later: PinChange = { ...PINNED, at: new Date("2026-11-11T23:00:00Z"), action: "unpinned", fromSlot: 2 };

        expect(describeChanges([later, PINNED])).toBe(`${describeChange(later)}\n${describeChange(PINNED)}`);
    });
});
