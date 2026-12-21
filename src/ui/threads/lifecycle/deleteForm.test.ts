import { describe, expect, it } from "vitest";
import { fieldNamed, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LivePostView } from "../../../rotation/index.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { threadToken } from "../fields/threadTokens.js";
import { layOutDelete } from "./deleteForm.js";
import type { DeleteView } from "./deleteForm.js";

// The delete form's choices: End it first, offered while the thread has a live post to end.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const REGULAR_MT: ThreadConfig = {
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
const LIVE_POST: LivePostView = {
    postId: "t3_live",
    title: "Weekly megathread 15 November",
    body: "Body",
    numberOfComments: 312,
    ownText: undefined,
};

const FP = "0123456789abcdef";
const UNPINNED: ThreadConfig = { ...REGULAR_MT, slot: null, sticky: false };
/** regular-mt ended: with a live post in its view, its ending is unfinished. */
const ENDED: ThreadConfig = { ...REGULAR_MT, enabled: false, ended: true };

function deleteView(fields: Partial<DeleteView> = {}): DeleteView {
    return { config: REGULAR_MT, fingerprint: FP, livePost: LIVE_POST, unsavedEdits: false, ...fields };
}

describe("the delete form's End it first", (): void => {
    it("offers to end the thread first while it has a live post", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutDelete(deleteView());

        expect(optionLabels(form.fields, "confirm")).toStrictEqual([
            "End regular-mt, then delete it: its live post gets its final note, is unpinned and locked",
            "Delete regular-mt: its live post stays pinned and open",
            "Keep regular-mt",
        ]);
        expect(optionValues(form.fields, "confirm")).toStrictEqual(["end-then-delete", "delete", "keep"]);
        expect(fieldNamed(form.fields, "confirm")?.helpText).toBe(THREAD_PROMPTS.deleteConfirm);
    });

    it.for<readonly [string, Partial<DeleteView>]>([
        ["a thread without a live post", { livePost: undefined }],
        ["an ended thread whose ending is done", { config: ENDED, livePost: undefined }],
    ])("offers no ending first for %s", TEST_OPTIONS, ([, fields]): void => {
        expect.assertions(1);

        expect(optionLabels(layOutDelete(deleteView(fields)).fields, "confirm")).toStrictEqual([
            "Delete regular-mt: its live post stays pinned and open",
            "Keep regular-mt",
        ]);
    });

    it("offers an ended thread whose ending is unfinished only to end it first, or keep it", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutDelete(deleteView({ config: ENDED }));

        expect(optionValues(form.fields, "confirm")).toStrictEqual(["end-then-delete", "keep"]);
        expect(form.description).toContain(
            'Its ending is not finished: its live post "Weekly megathread 15 November" still has to get its final note and be unpinned and locked.',
        );
    });

    it("words the choice's help", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(THREAD_PROMPTS.deleteConfirm).toBe(
            "Ending first gives the live post its final note, unpins and locks it. An unfinished ending or another edit stops deletion. Keep changes nothing.",
        );
    });
});

describe(layOutDelete, (): void => {
    it(
        "says what deleting forgets and keeps, and asks to end it first, delete it or keep it",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            const form = layOutDelete(deleteView());

            expect(form.description).toBe(
                'Deleting is final. Sticky Manager forgets regular-mt. Its live post "Weekly megathread 15 November" stays as it is, pinned and open, and its slot is free for Pin to slot. A thread added later under the same name starts with a new post.',
            );
            expect(fieldNamed(form.fields, "confirm")).toStrictEqual({
                type: "select",
                name: "confirm",
                label: "Choice",
                options: [
                    {
                        label: "End regular-mt, then delete it: its live post gets its final note, is unpinned and locked",
                        value: "end-then-delete",
                    },
                    { label: "Delete regular-mt: its live post stays pinned and open", value: "delete" },
                    { label: "Keep regular-mt", value: "keep" },
                ],
                required: true,
                helpText: THREAD_PROMPTS.deleteConfirm,
            });
            expect(optionValues(form.fields, "thread")).toStrictEqual([threadToken(FP, "regular-mt")]);
        },
    );

    it.for<readonly [string, Partial<DeleteView>, string]>([
        ["no live post", { livePost: undefined }, "It has no live post."],
        [
            "an unpinned thread's live post",
            { config: UNPINNED },
            'Its live post "Weekly megathread 15 November" stays as it is, open.',
        ],
        ["unsaved edits", { unsavedEdits: true }, "Your changes in the thread form were not saved."],
    ])("words %s", TEST_OPTIONS, ([, fields, sentence]): void => {
        expect.assertions(1);

        expect(layOutDelete(deleteView(fields)).description).toContain(sentence);
    });
});
