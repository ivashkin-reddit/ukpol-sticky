import { describe, expect, it } from "vitest";
import { OWN_TEXT_ENTRY, THREAD_ENTRY } from "../../../../tests/support/changeFixtures.js";
import type { ThreadEntry } from "../../../changes/index.js";
import { ADD_FORM_PLACES, THREAD_FORM_PLACES, THREAD_FORM_SETTINGS } from "../fields/threadFields.js";
import { conflictHelp, placeProblems } from "./threadHelp.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(placeProblems, (): void => {
    it(
        "puts each problem beside its field, joining those that share one, and the rest in the notice",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            expect(
                placeProblems(
                    [
                        { kind: "sharedSlot", slot: 2, configNames: ["a", "b"] },
                        { kind: "tooManyPinned", count: 7 },
                        { kind: "deleted", configName: "a" },
                        { kind: "backupTooLarge", length: 512_345 },
                    ],
                    THREAD_FORM_PLACES,
                ),
            ).toStrictEqual({
                help: {
                    pin: "a and b both ask for slot 2; each pinned thread needs its own slot. Paused and ended threads still reserve slots. Choose Not pinned on one to free its slot. 7 threads are pinned, but Reddit holds at most 6 highlights.",
                },
                notice: "a was deleted. Together the thread configs would fill 512,345 of the backup's 500,000 characters. Shorten a body or end note, or delete a paused thread.",
            });
        },
    );

    it("shows too many running where each form asks whether the thread runs", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const problem = { kind: "tooManyRunning", count: 11 } as const;
        const text = "11 managed threads would run. At most 10 managed threads can run at once.";

        expect(placeProblems([problem], THREAD_FORM_PLACES)).toStrictEqual({ help: { then: text }, notice: undefined });
        expect(placeProblems([problem], ADD_FORM_PLACES)).toStrictEqual({ help: { start: text }, notice: undefined });
    });

    it("has nothing to place for no problems", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(placeProblems([], THREAD_FORM_PLACES)).toStrictEqual({ help: {}, notice: undefined });
    });
});

describe(conflictHelp, (): void => {
    it("says beside each field the form shows who changed it, when, and to what", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            conflictHelp(
                {
                    ...THREAD_ENTRY,
                    moderator: "other_mod",
                    fields: [
                        { field: "title", before: "Old", after: "New" },
                        { field: "slot", before: "1", after: "2" },
                        { field: "lockOnRefresh", before: undefined, after: "true" },
                        { field: "postTime", before: "16:00", after: undefined },
                        { field: "body", before: "4 characters", after: "9 characters" },
                    ],
                },
                THREAD_FORM_SETTINGS,
            ),
        ).toStrictEqual({
            title: "u/other_mod changed this at 2026-11-15 10:02 UTC; it is now New.",
            pin: "u/other_mod changed this at 2026-11-15 10:02 UTC.",
            lockOnRefresh: "u/other_mod changed this at 2026-11-15 10:02 UTC.",
            postTime: "u/other_mod changed this at 2026-11-15 10:02 UTC.",
        });
    });

    it("names Sticky Manager beside a field its own change touched", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const ended: ThreadEntry = {
            ...THREAD_ENTRY,
            action: "ended",
            moderator: undefined,
            fields: [{ field: "title", before: "Old", after: "New" }],
        };

        expect(conflictHelp(ended, THREAD_FORM_SETTINGS)).toStrictEqual({
            title: "Sticky Manager changed this at 2026-11-15 10:02 UTC; it is now New.",
        });
    });

    it("has no help for a change that names no field, or none", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(conflictHelp(OWN_TEXT_ENTRY, THREAD_FORM_SETTINGS)).toStrictEqual({});
        expect(conflictHelp(undefined, THREAD_FORM_SETTINGS)).toStrictEqual({});
    });

    it(
        "adds, beside each field both moderators changed, that the moderator's value is kept",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            // The last change named the title; an earlier one changed the comment cap, which the history entry omits.
            const lastChange = {
                ...THREAD_ENTRY,
                moderator: "other_mod",
                fields: [{ field: "title", before: "Old", after: "New" }],
            };

            expect(conflictHelp(lastChange, THREAD_FORM_SETTINGS, ["title", "maxComments"])).toStrictEqual({
                title: "u/other_mod changed this at 2026-11-15 10:02 UTC; it is now New. Yours is kept; save to apply it, or change it.",
                maxComments:
                    "Another moderator changed this since you opened the form. Yours is kept; save to apply it, or change it.",
            });
        },
    );
});
