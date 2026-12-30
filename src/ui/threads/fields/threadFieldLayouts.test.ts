import { describe, expect, it } from "vitest";
import { fieldNamed } from "../../../../tests/support/formFields.js";
import { choiceField } from "../../shared/selectFields.js";
import { livePostTextField, nameField, settingsFields, textFields, yamlField } from "./threadFieldLayouts.js";
import type { SettingsValues } from "./threadFields.js";

// The shared fields' standing help: what each field does, and what saving it changes.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SETTINGS: SettingsValues = {
    title: "Weekly megathread",
    frequency: "sundays",
    postTime: "16:00",
    maxComments: 500,
    ageLimit: undefined,
    pin: "1",
    lockOnRefresh: false,
};

describe(settingsFields, (): void => {
    it.for<readonly [string, string]>([
        [
            "title",
            "Up to 300 characters. {{date …}} becomes the date, e.g. {{date d MMMM yyyy}}. Reddit can't change titles, so a new title shows from the next rotation. Today: Weekly megathread (283 characters left).",
        ],
        [
            "frequency",
            "When the live post rotates by time, at the post time. Every recurring thread also rotates at its comment cap. A one-off thread's live post is never replaced: it ends at its age limit or comment cap.",
        ],
        [
            "postTime",
            "HH:mm, 24-hour, in UTC: 16:00 is 4pm in winter and 5pm in British Summer Time. Ignored for Only at the comment cap and One-off.",
        ],
        [
            "maxComments",
            "The live post rotates when it has this many comments. A one-off thread ends at it instead, and may leave it at 0, for none, if it has an age limit.",
        ],
        [
            "ageLimit",
            "One-off threads only: the thread ends this many hours after its live post appears, 1 to 720. Leave it at 0, for none, to end only at the comment cap. Ignored for other frequencies.",
        ],
        [
            "pin",
            "Where the live post is pinned among the subreddit's six highlights. Slots 1 and 2 are old.reddit's stickies. Same slot as the last live post keeps the slot it holds, even one set with Pin to slot. Paused and ended threads reserve their slots. Choose Not pinned on the other thread to free its slot.",
        ],
        ["lockOnRefresh", "Locks each live post as it is replaced, so discussion moves to the new one."],
    ])("gives %s its standing help", TEST_OPTIONS, ([name, help]): void => {
        expect.assertions(1);

        expect(fieldNamed(settingsFields(SETTINGS, [], {}), name)?.helpText).toBe(help);
    });

    it("identifies a slot reserved by an ended thread", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const fields = settingsFields(SETTINGS, [{ slot: 4, configName: "News", lifecycle: "ended" }], {});

        expect(fieldNamed(fields, "pin")?.options?.map(({ label }): string => label)).toContain(
            "Slot 4: News (ended, reserved)",
        );
    });

    it("shows a problem beside a select in place of its standing help", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const problem = "Slot 1 is wc-01's.";

        expect(fieldNamed(settingsFields(SETTINGS, [], { pin: problem }), "pin")?.helpText).toBe(problem);
    });
});

describe(textFields, (): void => {
    it.for<readonly [string, string]>([
        ["body", "The text of the live post now and of every later post. Up to 40,000 characters."],
        [
            "endNote",
            "Up to 10,000 characters, posted on each live post as it rotates. {{new post}} becomes a link to the new live post.",
        ],
        [
            "finalNote",
            "The comment pinned on the live post when the thread ends: by End now, a sunset, or a one-off's limit. Leave it empty for none; ending still unpins and locks the post. Up to 10,000 characters.",
        ],
    ])("gives %s its standing help", TEST_OPTIONS, ([name, help]): void => {
        expect.assertions(1);

        expect(fieldNamed(textFields({ body: "B", endNote: "", finalNote: "" }, {}), name)?.helpText).toBe(help);
    });
});

describe("the single fields", (): void => {
    it("gives the name, the live post's text and a pasted list their standing help", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(nameField("", {}).helpText).toBe("Up to 64 characters. Fixed once created.");
        expect(livePostTextField("T", {}).helpText).toBe(
            "Up to 40,000 characters, saved as written: {{date …}} is not filled in.",
        );
        expect(yamlField("", "Standing.", {}).helpText).toBe("Standing. Up to 500,000 characters.");
    });
});

describe(choiceField, (): void => {
    const field = { name: "next", label: "Next", options: [], chosen: undefined, standing: "Standing help." };

    it("shows its standing help, or what was given for it instead", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(choiceField(field, {}).helpText).toBe("Standing help.");
        expect(choiceField(field, { next: "A problem." }).helpText).toBe("A problem.");
    });
});
