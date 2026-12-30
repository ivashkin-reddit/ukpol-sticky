import { describe, expect, it } from "vitest";
import { EVERY_FORM } from "../../../tests/support/formViews.js";
import type { FormFieldView, FormView } from "../../../tests/support/formViews.js";

// Every field a moderator can change, on every form, has help: the prompt rules in AGENTS.md, "Form wording".

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** Every field a moderator can change, groups opened. Disabled fields (identities, read-only lists) are not. */
function changeable(fields: readonly FormFieldView[]): readonly FormFieldView[] {
    return fields.flatMap((field: FormFieldView): readonly FormFieldView[] => {
        if (field.fields !== undefined) {
            return changeable(field.fields);
        }

        return field.disabled === true ? [] : [field];
    });
}

/** The labels of the fields a moderator can change that have no help. */
function withoutHelp(form: FormView): readonly string[] {
    return changeable(form.fields)
        .filter((field: FormFieldView): boolean => (field.helpText ?? "") === "")
        .map((field: FormFieldView): string => field.label);
}

describe("every form's prompts", (): void => {
    it.for(EVERY_FORM)(
        "give each field a moderator can change on the %s form its help",
        TEST_OPTIONS,
        ([, form]): void => {
            expect.assertions(1);

            expect(withoutHelp(form)).toStrictEqual([]);
        },
    );

    it("finds a field with no help, inside a group too, and skips disabled fields", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const form: FormView = {
            fields: [
                { type: "string", name: "shown", label: "Shown", disabled: true },
                { type: "group", label: "Group", fields: [{ type: "boolean", name: "lock", label: "Lock" }] },
                { type: "select", name: "pin", label: "Pin", options: [], helpText: "Help." },
            ],
        };

        expect(withoutHelp(form)).toStrictEqual(["Lock"]);
    });
});
