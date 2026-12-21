import type { Form, FormField } from "@devvit/web/shared";
import { describe, expect, it } from "vitest";
import { EVERY_FORM } from "../../../tests/support/formViews.js";
import type { FormFieldView, FormView } from "../../../tests/support/formViews.js";
import { forApps, shownText } from "./shownText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const TOPIC: FormField = {
    type: "select",
    name: "topic",
    label: "Topic",
    options: [{ label: "Getting started", value: "getting-started" }],
    required: true,
    helpText: "Show opens the topic you choose.",
};
const IDENTITY: FormField = {
    type: "select",
    name: "thread",
    label: "Thread",
    options: [{ label: "wc-02", value: "thread:wc-02:0123" }],
    defaultValue: ["thread:wc-02:0123"],
    disabled: true,
    required: true,
};
const TITLE_INPUT: FormField = { type: "string", name: "title", label: "Title", helpText: "Up to 300 characters." };

function form(fields: readonly FormField[], description: string | undefined = "Choose a topic, then Show."): Form {
    return {
        title: "Sticky Manager help",
        description,
        fields: [...fields],
        acceptLabel: "Show",
        cancelLabel: "Close",
    };
}

describe(forApps, (): void => {
    it("moves read-only text into the description, after the description's own sentences", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(forApps(form([TOPIC, shownText("topicText", "Getting started", "First.\n\nSecond.")]))).toStrictEqual({
            title: "Sticky Manager help",
            description: "Choose a topic, then Show.\n\nGetting started:\nFirst.\n\nSecond.",
            fields: [TOPIC],
            acceptLabel: "Show",
            cancelLabel: "Close",
        });
    });

    it("words one line after its label, and parts each text from the next by a blank line", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const status = forApps(
            form(
                [
                    shownText("summary", "Summary", "2 managed threads: 2 running."),
                    shownText("changes", "Latest changes", "Added wc-02.\nPaused wc-01."),
                ],
                "As of 2026-12-14 10:00 UTC.",
            ),
        );

        expect(status.description).toBe(
            "As of 2026-12-14 10:00 UTC.\n\nSummary: 2 managed threads: 2 running.\n\nLatest changes:\nAdded wc-02.\nPaused wc-01.",
        );
    });

    it("puts a group's text under its label, and drops the group it leaves empty", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const group: FormField = {
            type: "group",
            label: "wc-02: needs attention",
            fields: [
                shownText("live-post", "Live post", "Could not read t3_wc from Reddit."),
                shownText("attention", "Needs attention", "Its last refresh failed.\nIts live post could not be read."),
            ],
        };

        expect(
            forApps({ title: "Sticky Manager help", fields: [group], acceptLabel: "Show", cancelLabel: "Close" }),
        ).toStrictEqual({
            title: "Sticky Manager help",
            description:
                "wc-02: needs attention\nLive post: Could not read t3_wc from Reddit.\nNeeds attention:\nIts last refresh failed.\nIts live post could not be read.",
            fields: [],
            acceptLabel: "Show",
            cancelLabel: "Close",
        });
    });

    it("keeps a group's choices, without its read-only text", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const group: FormField = {
            type: "group",
            label: "Settings",
            fields: [shownText("note", "Note", "Saved."), TITLE_INPUT],
        };

        expect(forApps(form([group])).fields).toStrictEqual([
            { type: "group", label: "Settings", fields: [TITLE_INPUT] },
        ]);
    });

    it("keeps identity selects, inputs and choices in order", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const fields = [IDENTITY, shownText("a", "A", "a"), TITLE_INPUT, shownText("b", "B", "b"), TOPIC];

        expect(forApps(form(fields)).fields).toStrictEqual([IDENTITY, TITLE_INPUT, TOPIC]);
    });

    it("leaves a form with no read-only text as it is", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const unchanged = form([IDENTITY, TITLE_INPUT, TOPIC]);

        expect(forApps(unchanged)).toStrictEqual(unchanged);
    });
});

/** The fields of `fields`, a group's included, in order. */
function everyField(fields: readonly FormFieldView[]): readonly FormFieldView[] {
    return fields.flatMap((field: FormFieldView): readonly FormFieldView[] =>
        field.fields === undefined ? [field] : everyField(field.fields),
    );
}

function isReadOnlyText(field: FormFieldView): boolean {
    return field.type === "paragraph" && field.disabled === true;
}

describe("every form in the apps' layout", (): void => {
    it.for(EVERY_FORM)(
        "keeps no read-only text field, and every other field, on the %s form",
        TEST_OPTIONS,
        ([, built]): void => {
            expect.assertions(2);

            const builtView: FormView = built;
            const laidOut: FormView = forApps(built);

            expect(everyField(laidOut.fields).filter(isReadOnlyText)).toStrictEqual([]);
            expect(everyField(laidOut.fields)).toStrictEqual(
                everyField(builtView.fields).filter((field: FormFieldView): boolean => !isReadOnlyText(field)),
            );
        },
    );
});
