import { describe, expect, it } from "vitest";
import { fieldNamed, fieldNames, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LivePostView } from "../../../rotation/index.js";
import type { OwnTextRecord } from "../../../rotation/views.js";
import { textFieldFingerprints } from "../fields/threadMerge.js";
import { livePostToken, threadToken } from "../fields/threadTokens.js";
import { layOutLivePostText, layOutText } from "./textForms.js";
import type { TextView } from "./textForms.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FP = "0123456789abcdef";
const REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    maxComments: 500,
    body: "Body",
    endNote: "Continued in {{new post}}.",
};
const OWN_TEXT: OwnTextRecord = {
    configName: "regular-mt",
    moderator: "mod_user",
    at: new Date("2026-11-14T10:02:00Z"),
};
const LIVE_POST: LivePostView = {
    postId: "t3_live",
    title: "Weekly megathread 15 November",
    body: "Own text",
    numberOfComments: 312,
    ownText: OWN_TEXT,
};

function textView(fields: Partial<TextView> = {}): TextView {
    return {
        config: REGULAR_MT,
        fingerprint: FP,
        values: undefined,
        ownText: undefined,
        help: {},
        notice: undefined,
        ...fields,
    };
}

describe(layOutText, (): void => {
    it("carries the thread, then shows its body, end note and final note", TEST_OPTIONS, (): void => {
        expect.assertions(5);

        const form = layOutText(textView());

        expect(fieldNames(form.fields)).toStrictEqual(["thread", "body", "endNote", "finalNote"]);
        expect(form.description).toBe(
            "The body applies to the live post now and to every later post. The end note is posted on each live post as it rotates; the final note when the thread ends.",
        );
        expect(optionValues(form.fields, "thread")).toStrictEqual([
            threadToken(FP, "regular-mt", textFieldFingerprints(REGULAR_MT)),
        ]);
        expect(fieldNamed(form.fields, "body")).toMatchObject({
            defaultValue: "Body",
            required: true,
            helpText: "The text of the live post now and of every later post. Up to 40,000 characters.",
        });
        expect(fieldNamed(form.fields, "endNote")).toMatchObject({
            defaultValue: "Continued in {{new post}}.",
            helpText:
                "Up to 10,000 characters, posted on each live post as it rotates. {{new post}} becomes a link to the new live post.",
        });
    });

    it("asks what happens to the live post's own text, when it has some", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutText(textView({ ownText: OWN_TEXT }));

        expect(optionLabels(form.fields, "ownText")).toStrictEqual([
            "Replace u/mod_user's live post text (set 2026-11-14 10:02 UTC) with the new body",
            "Keep it until the next rotation",
        ]);
        expect(fieldNamed(form.fields, "ownText")).toMatchObject({
            required: true,
            helpText: "Asked only when the body changes.",
        });
    });

    it("shows the moderator's texts again, with each field's help", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutText(
            textView({
                values: { body: "Mine", endNote: "", finalNote: "" },
                help: { body: "Together the thread configs would fill too much." },
                notice: "A notice.",
            }),
        );

        expect(fieldNamed(form.fields, "body")).toMatchObject({
            defaultValue: "Mine",
            helpText: "Together the thread configs would fill too much.",
        });
        expect(fieldNamed(form.fields, "endNote")?.defaultValue).toBe("");
        expect(form.description?.endsWith("the final note when the thread ends. A notice.")).toBe(true);
    });
});

describe(layOutLivePostText, (): void => {
    it("carries the live post and the fingerprint of its text, then shows the text", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutLivePostText({
            configName: "regular-mt",
            livePost: LIVE_POST,
            fingerprint: FP,
            text: "Own text",
            help: {},
            notice: undefined,
        });

        expect(fieldNamed(form.fields, "livePost")).toStrictEqual({
            type: "select",
            name: "livePost",
            label: "Live post",
            options: [{ label: "Weekly megathread 15 November", value: livePostToken(FP, "t3_live", "regular-mt") }],
            defaultValue: [livePostToken(FP, "t3_live", "regular-mt")],
            disabled: true,
            required: true,
        });
        expect(fieldNamed(form.fields, "text")).toMatchObject({ defaultValue: "Own text", required: true });
        expect(form.description).toBe("This post only, until it rotates. Reddit can't change titles.");
    });
});

describe("the text forms' descriptions", (): void => {
    it("say what the text form is for, before a notice", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(layOutText(textView({ notice: "Shown again." })).description).toBe(
            "The body applies to the live post now and to every later post. The end note is posted on each live post as it rotates; the final note when the thread ends. Shown again.",
        );
    });

    it("say what the live post text form is for, before a notice", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const form = layOutLivePostText({
            configName: "regular-mt",
            livePost: LIVE_POST,
            fingerprint: FP,
            text: "Own text",
            help: {},
            notice: "Shown again.",
        });

        expect(form.description).toBe("This post only, until it rotates. Reddit can't change titles. Shown again.");
    });
});
