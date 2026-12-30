import { describe, expect, it } from "vitest";
import { fieldNamed, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { layOutThreads } from "./threadForms.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    maxComments: 500,
    body: "Body",
};

describe(layOutThreads, (): void => {
    it("offers Help last, says what Open does, and opens with what the form is for", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const form = layOutThreads({ configs: [REGULAR_MT], problems: [], notice: "Shown again." });

        expect(optionValues(form.fields, "open").at(-1)).toBe("action:help");
        expect(optionLabels(form.fields, "open").at(-1)).toBe("Help");
        expect(fieldNamed(form.fields, "open")?.helpText).toBe(
            "The Open button opens what you choose: a thread's form, the add form, the import form, or help.",
        );
        expect(form.description).toBe(
            "Choose a thread to change it, or Add a thread, Import thread configs or Help. Shown again. 1 of 10 running.",
        );
    });

    it("offers Import and Help when the stored thread configs cannot be read", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutThreads({ configs: "unreadable", problems: [], notice: undefined });

        expect(optionValues(form.fields, "open")).toStrictEqual(["action:import", "action:help"]);
        expect(form.description).toBe(
            "Sticky Manager can't read its stored thread configs. Restore the latest backup with Import.",
        );
    });
});
