import { describe, expect, it } from "vitest";
import type { Change, ThreadAction, ThreadEntry } from "../../../changes/index.js";
import { describeConflict, finalNoteHint, savedToast } from "./threadText.js";

// The threads forms' wording of the lifecycle: the toasts after a save, and a conflict with a lifecycle change.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const AT = new Date("2026-12-08T10:00:00Z");

function entry(action: ThreadAction, fields: ThreadEntry["fields"] = []): ThreadEntry {
    return { kind: "thread", at: AT, moderator: "mod_user", action, configName: "regular-mt", fields };
}

describe("savedToast for the lifecycle", (): void => {
    it.for<readonly [ThreadEntry, string]>([
        [entry("ended"), "Ended regular-mt."],
        [entry("startedAgain"), "Started regular-mt again: its new live post appears in a few seconds."],
        [entry("sunsetSet"), "Saved regular-mt: it ends at its next rotation instead of rotating."],
        [
            entry("sunsetSet", [{ field: "title", before: "Old", after: "New" }]),
            "Saved regular-mt: it ends at its next rotation instead of rotating. Also saved its title.",
        ],
        [entry("sunsetCancelled"), "Cancelled regular-mt's sunset: it rotates as before."],
    ])("words %j", TEST_OPTIONS, ([saved, toast]): void => {
        expect.assertions(1);

        expect(savedToast(saved, true)).toBe(toast);
    });
});

describe(finalNoteHint, (): void => {
    it.for<readonly [string, ThreadEntry, string | undefined, string]>([
        [
            "a sunset on a thread with no final note, saying where to add one",
            entry("sunsetSet"),
            undefined,
            ' It has no final note; to add one, open it again and choose "Save, then open the text form (body, end note, final note)".',
        ],
        ["a sunset on a thread with a final note, saying nothing", entry("sunsetSet"), "Thanks, all.", ""],
        ["any other save, saying nothing", entry("changed"), undefined, ""],
    ])("words %s", TEST_OPTIONS, ([, saved, finalNote, hint]): void => {
        expect.assertions(1);

        expect(finalNoteHint(saved, finalNote)).toBe(hint);
    });
});

describe("describeConflict with a lifecycle change", (): void => {
    it.for<readonly [Change, string]>([
        [
            entry("startedAgain"),
            "u/mod_user started regular-mt again at 2026-12-08 10:00 UTC since you opened it. Your values are below; save again to apply them.",
        ],
        [
            { ...entry("ended"), moderator: undefined, endedBecause: { kind: "ageLimit", hours: 48 } },
            "Sticky Manager ended regular-mt at 2026-12-08 10:00 UTC since you opened it. Your values are below; save again to apply them.",
        ],
        [
            {
                kind: "rotation",
                at: AT,
                moderator: "mod_user",
                configName: "regular-mt",
                retired: { id: "t3_old", title: "Old" },
                published: { id: "t3_new", title: "New" },
            },
            "u/mod_user rotated this thread now at 2026-12-08 10:00 UTC since you opened it. Your values are below; save again to apply them.",
        ],
    ])("words %j", TEST_OPTIONS, ([change, notice]): void => {
        expect.assertions(1);

        expect(describeConflict(change)).toBe(notice);
    });
});
