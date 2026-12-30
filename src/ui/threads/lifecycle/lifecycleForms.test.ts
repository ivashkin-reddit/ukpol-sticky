import { describe, expect, it } from "vitest";
import { fieldNamed, fieldNames, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import { REGULAR_MT } from "../../../../tests/support/threadsWorld.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { livePostToken, lifecycleToken } from "../fields/threadTokens.js";
import { layOutEndNow, layOutRotateNow } from "./lifecycleForms.js";
import type { EndNowView } from "./lifecycleForms.js";

// The forms that ask before a lifecycle action.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FP = "0123456789abcdef";
const LIVE = { postId: "t3_live", title: "Weekly megathread 15 November" };

function endNowView(fields: Partial<EndNowView> = {}): EndNowView {
    return {
        config: { ...REGULAR_MT, finalNote: "Thanks, all." },
        fingerprint: FP,
        livePost: LIVE,
        unsavedEdits: false,
        finalNote: undefined,
        help: {},
        notice: undefined,
        ...fields,
    };
}

describe(layOutEndNow, (): void => {
    it("says what ending does, offers the final note, and asks for a choice", TEST_OPTIONS, (): void => {
        expect.assertions(5);

        const form = layOutEndNow(endNowView({ unsavedEdits: true }));

        expect(form.title).toBe("End regular-mt?");
        expect(form.description).toBe(
            'End regular-mt now: its live post "Weekly megathread 15 November" will be unpinned and locked without a replacement. Leave the final note blank to skip it. regular-mt stays listed as ended until you delete it or start it again. Your changes in the thread form were not saved.',
        );
        expect(fieldNames(form.fields)).toStrictEqual(["thread", "finalNote", "confirm"]);
        expect(fieldNamed(form.fields, "finalNote")).toMatchObject({
            defaultValue: "Thanks, all.",
            helpText: THREAD_PROMPTS.finalNote,
        });
        expect(optionLabels(form.fields, "confirm")).toStrictEqual([
            "End regular-mt now: lock and unpin its live post",
            "Keep regular-mt as it is",
        ]);
    });

    it("carries the thread and its fingerprint, and asks the choice with its help", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutEndNow(endNowView());

        expect(optionValues(form.fields, "thread")).toStrictEqual([lifecycleToken(FP, "regular-mt", "t3_live")]);
        expect(optionValues(form.fields, "confirm")).toStrictEqual(["end", "keep"]);
        expect(fieldNamed(form.fields, "confirm")).toMatchObject({
            required: true,
            helpText: THREAD_PROMPTS.endConfirm,
        });
    });

    it("shows the moderator's final note again, with a problem beside it, and a notice", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutEndNow(
            endNowView({ finalNote: "Mine", help: { finalNote: "Too long." }, notice: "A notice." }),
        );

        expect(fieldNamed(form.fields, "finalNote")).toMatchObject({ defaultValue: "Mine", helpText: "Too long." });
        expect(form.description).toMatch(/^End regular-mt now: .+ A notice\. /v);
    });

    it(
        "keeps the final note on offer for a thread without a live post, so ending it erases nothing",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(4);

            const form = layOutEndNow(endNowView({ livePost: undefined }));

            expect(fieldNamed(form.fields, "confirm")?.helpText).toBe(THREAD_PROMPTS.confirm);

            expect(optionLabels(form.fields, "confirm")).toStrictEqual([
                "Mark regular-mt as ended",
                "Keep regular-mt as it is",
            ]);

            expect(form.description).toBe(
                "regular-mt has no live post, so ending it only marks it ended, keeping the final note below. regular-mt stays listed as ended until you delete it or start it again.",
            );
            expect(fieldNamed(form.fields, "finalNote")?.defaultValue).toBe("Thanks, all.");
        },
    );
});

describe(layOutRotateNow, (): void => {
    it("says what rotating does, carries the live post, and asks for a choice", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const form = layOutRotateNow({
            config: { ...REGULAR_MT, sunset: true },
            fingerprint: FP,
            livePost: LIVE,
            unsavedEdits: false,
        });

        expect(form.description).toBe(
            'Rotate regular-mt now: a new live post replaces "Weekly megathread 15 November", which is retired as at a scheduled rotation. Its next rotation counts from the new post. Its sunset carries over to the new post.',
        );
        expect(optionValues(form.fields, "livePost")).toStrictEqual([livePostToken(FP, "t3_live", "regular-mt")]);
        expect(optionLabels(form.fields, "confirm")).toStrictEqual([
            "Rotate regular-mt now: publish a new live post",
            "Keep the current live post",
        ]);
        expect(optionValues(form.fields, "confirm")).toStrictEqual(["rotate", "keep"]);
    });

    it("says when the thread form's changes were not saved", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const form = layOutRotateNow({ config: REGULAR_MT, fingerprint: FP, livePost: LIVE, unsavedEdits: true });

        expect(form.description).toBe(
            'Rotate regular-mt now: a new live post replaces "Weekly megathread 15 November", which is retired as at a scheduled rotation. Its next rotation counts from the new post. Your changes in the thread form were not saved.',
        );
    });
});

describe("the End now form's description", (): void => {
    it("opens with what ending does, before a notice", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(layOutEndNow(endNowView({ notice: "Shown again." })).description).toMatch(
            /^End regular-mt now: its live post "Weekly megathread 15 November" will be unpinned and locked without a replacement\. Leave the final note blank to skip it\. Shown again\./v,
        );
    });
});
