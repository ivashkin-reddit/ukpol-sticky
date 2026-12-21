import { describe, expect, it } from "vitest";
import { fieldNamed, fieldNames, optionLabels } from "../../../../tests/support/formFields.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { settingsFields, textFields } from "./threadFieldLayouts.js";
import type { SettingsValues, TextValues } from "./threadFields.js";

// The threads forms' lifecycle fields: a one-off frequency, an age limit, and a final note.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const VALUES: SettingsValues = {
    title: "Budget day",
    frequency: "one-off",
    postTime: "",
    maxComments: undefined,
    ageLimit: 48,
    pin: "none",
    lockOnRefresh: false,
};
const TEXTS: TextValues = { body: "Body", endNote: "", finalNote: "Thanks." };

describe("the lifecycle fields' layout", (): void => {
    it("offers a one-off frequency last, with Frequency's standing help", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const fields = settingsFields(VALUES, [], {});

        expect(optionLabels(fields, "frequency").at(-1)).toBe("One-off: never replaced");
        expect(fieldNamed(fields, "frequency")?.helpText).toBe(THREAD_PROMPTS.frequency);
    });

    it("puts an optional age limit after the comment cap, which is optional too", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const fields = settingsFields(VALUES, [], {});

        expect(fieldNames(fields)).toStrictEqual([
            "title",
            "frequency",
            "monthly",
            "postTime",
            "maxComments",
            "ageLimit",
            "pin",
            "lockOnRefresh",
        ]);
        expect(fieldNamed(fields, "ageLimit")).toStrictEqual({
            type: "number",
            name: "ageLimit",
            label: "Age limit (hours)",
            defaultValue: 48,
            helpText: THREAD_PROMPTS.ageLimit,
        });
        expect(fieldNamed(fields, "maxComments")?.helpText).toBe(THREAD_PROMPTS.maxComments);
        expect(fieldNamed(fields, "maxComments")?.required).toBeUndefined();
    });

    it("puts the final note after the end note", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const fields = textFields(TEXTS, {});

        expect(fieldNames(fields)).toStrictEqual(["body", "endNote", "finalNote"]);
        expect(fieldNamed(fields, "finalNote")).toStrictEqual({
            type: "paragraph",
            name: "finalNote",
            label: "Final note",
            defaultValue: "Thanks.",
            lineHeight: 4,
            helpText: THREAD_PROMPTS.finalNote,
        });
    });

    it("shows a problem beside the age limit in place of its standing help", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const fields = settingsFields(VALUES, [], { ageLimit: "Not an age limit." });

        expect(fieldNamed(fields, "ageLimit")?.helpText).toBe("Not an age limit.");
    });
});

describe("the lifecycle fields' prompts", (): void => {
    it("say what each field does, in at most three short sentences", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        expect(THREAD_PROMPTS.frequency).toBe(
            "When the live post rotates by time, at the post time. Every recurring thread also rotates at its comment cap. A one-off thread's live post is never replaced: it ends at its age limit or comment cap.",
        );
        expect(THREAD_PROMPTS.maxComments).toBe(
            "The live post rotates when it has this many comments. A one-off thread ends at it instead, and may leave it at 0, for none, if it has an age limit.",
        );
        expect(THREAD_PROMPTS.ageLimit).toBe(
            "One-off threads only: the thread ends this many hours after its live post appears, 1 to 720. Leave it at 0, for none, to end only at the comment cap. Ignored for other frequencies.",
        );
        expect(THREAD_PROMPTS.finalNote).toBe(
            "The comment pinned on the live post when the thread ends: by End now, a sunset, or a one-off's limit. Leave it empty for none; ending still unpins and locks the post. Up to 10,000 characters.",
        );
    });
});
