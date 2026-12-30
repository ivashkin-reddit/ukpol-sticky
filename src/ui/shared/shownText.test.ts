import { describe, expect, it } from "vitest";
import { EVERY_FORM } from "../../../tests/support/formViews.js";
import type { FormFieldView } from "../../../tests/support/formViews.js";
import { shownText } from "./shownText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(shownText, (): void => {
    it("is a disabled paragraph one line tall for one line", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(shownText("summary", "Summary", "2 managed threads: 2 running.")).toStrictEqual({
            type: "paragraph",
            name: "summary",
            label: "Summary",
            defaultValue: "2 managed threads: 2 running.",
            lineHeight: 1,
            disabled: true,
        });
    });

    it("is as many lines tall as its text has", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(shownText("threads", "Threads", "regular-mt: running\nwc-01: paused\nwc-02: ended")).toStrictEqual({
            type: "paragraph",
            name: "threads",
            label: "Threads",
            defaultValue: "regular-mt: running\nwc-01: paused\nwc-02: ended",
            lineHeight: 3,
            disabled: true,
        });
    });
});

/** Every disabled field in `fields`, a group's included. */
function disabledFields(fields: readonly FormFieldView[]): readonly FormFieldView[] {
    return fields.flatMap((field: FormFieldView): readonly FormFieldView[] => {
        if (field.fields !== undefined) {
            return disabledFields(field.fields);
        }

        return field.disabled === true ? [field] : [];
    });
}

/** Whether `field` is an identity select, or read-only text as shownText makes it. */
function isIdentityOrShownText(field: FormFieldView): boolean {
    if (field.type === "select") {
        return true;
    }

    return (
        field.type === "paragraph" &&
        typeof field.defaultValue === "string" &&
        field.lineHeight === field.defaultValue.split("\n").length
    );
}

describe("every form's read-only text", (): void => {
    it.for(EVERY_FORM)("is shownText's, or an identity select, on the %s form", TEST_OPTIONS, ([, form]): void => {
        expect.assertions(1);

        expect(
            disabledFields(form.fields).filter((field: FormFieldView): boolean => !isIdentityOrShownText(field)),
        ).toStrictEqual([]);
    });
});
