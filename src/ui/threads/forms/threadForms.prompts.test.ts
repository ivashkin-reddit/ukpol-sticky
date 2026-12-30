import { describe, expect, it } from "vitest";
import { fieldNamed, optionLabels } from "../../../../tests/support/formFields.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LivePostView } from "../../../rotation/index.js";
import { layOutDelete } from "../lifecycle/deleteForm.js";
import { layOutAdd, layOutThread } from "./threadForms.js";
import type { ThreadView } from "./threadForms.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FP = "0123456789abcdef";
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

function threadView(fields: Partial<ThreadView> = {}): ThreadView {
    return {
        config: REGULAR_MT,
        fingerprint: FP,
        livePost: LIVE_POST,
        holders: [],
        values: undefined,
        help: {},
        notice: undefined,
        ...fields,
    };
}

describe(layOutThread, (): void => {
    it("names, in each Then choice, the form Continue opens next", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(optionLabels(layOutThread(threadView()).fields, "then")).toStrictEqual([
            "Save",
            "Preview changes without saving",
            "Save, then open the text form (body, end note, final note)",
            "Save, then open this live post's text form",
            "Save and pause",
            "Save and sunset",
            "Rotate now… (asks first)",
            "End now… (asks first)",
            "Delete… (asks first)",
        ]);
        expect(
            optionLabels(
                layOutThread(threadView({ config: { ...REGULAR_MT, enabled: false, ended: true } })).fields,
                "then",
            ),
        ).toStrictEqual([
            "Save",
            "Preview changes without saving",
            "Save, then open the text form (body, end note, final note)",
            "Save and start again",
            "Delete… (asks first)",
        ]);
    });

    it("says beside Then what Continue does, unless a problem is shown there", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const problem = "At most 10 managed threads can run at once.";

        expect(fieldNamed(layOutThread(threadView()).fields, "then")?.helpText).toBe(
            "Preview saves nothing. Starting, resuming and choices marked asks first require confirmation. The text choices save settings before opening the next form.",
        );
        expect(fieldNamed(layOutThread(threadView({ help: { then: problem } })).fields, "then")?.helpText).toBe(
            problem,
        );
    });

    it("opens its description with what the form is for, before a notice", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(layOutThread(threadView({ notice: "Shown again." })).description).toBe(
            'Change regular-mt\'s settings, then choose what Continue does. Shown again. Running. Live post: "Weekly megathread 15 November", 312 of 500 comments.',
        );
    });
});

describe(layOutAdd, (): void => {
    it("says what the form is for, and what Start does", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutAdd({ values: undefined, holders: [], help: {}, notice: undefined });

        expect(form.description).toBe("A new managed thread: its settings, its text, and whether it starts now.");
        expect(fieldNamed(form.fields, "start")?.helpText).toBe(
            "Paused saves a draft. Running opens a review first. Confirming can publish within seconds. At most 10 threads run at once.",
        );
    });
});

describe(layOutDelete, (): void => {
    it("says beside the choice what Continue does", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const form = layOutDelete({ config: REGULAR_MT, fingerprint: FP, livePost: LIVE_POST, unsavedEdits: false });

        expect(fieldNamed(form.fields, "confirm")?.helpText).toBe(
            "Ending first posts the final note if set, then unpins and locks the post. An unfinished ending, a rotation or another edit stops deletion. Keep changes nothing.",
        );
    });
});
