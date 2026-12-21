import { describe, expect, it } from "vitest";
import { fieldNamed, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LivePostView } from "../../../rotation/index.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { layOutThread } from "./threadForms.js";
import type { ThreadView } from "./threadForms.js";

// The thread form's Then: the choices a thread's state offers, the lifecycle among them.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    frequency: "sundays",
    postTime: "16:00",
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

const RUNNING_RECURRING = [
    "Save",
    "Preview changes without saving",
    "Save, then open the text form (body, end note, final note)",
    "Save, then open this live post's text form",
    "Save and pause",
    "Save and sunset",
    "Rotate now… (asks first)",
    "End now… (asks first)",
    "Delete… (asks first)",
];
const RUNNING_SUNSET = [
    "Save",
    "Preview changes without saving",
    "Save, then open the text form (body, end note, final note)",
    "Save, then open this live post's text form",
    "Save and pause",
    "Save and cancel the sunset",
    "Rotate now… (asks first)",
    "End now… (asks first)",
    "Delete… (asks first)",
];
const RUNNING_ONE_OFF = [
    "Save",
    "Preview changes without saving",
    "Save, then open the text form (body, end note, final note)",
    "Save, then open this live post's text form",
    "Save and pause",
    "End now… (asks first)",
    "Delete… (asks first)",
];
const PAUSED_RECURRING = [
    "Save",
    "Preview changes without saving",
    "Save, then open the text form (body, end note, final note)",
    "Save, then open this live post's text form",
    "Save and resume",
    "Save and sunset",
    "End now… (asks first)",
    "Delete… (asks first)",
];
const RUNNING_NO_LIVE_POST = [
    "Save",
    "Preview changes without saving",
    "Save, then open the text form (body, end note, final note)",
    "Save and pause",
    "Save and sunset",
    "End now… (asks first)",
    "Delete… (asks first)",
];
const ENDED = [
    "Save",
    "Preview changes without saving",
    "Save, then open the text form (body, end note, final note)",
    "Save and start again",
    "Delete… (asks first)",
];

function viewOf(config: ThreadConfig, livePost: LivePostView | undefined): ThreadView {
    return {
        config,
        fingerprint: "0123456789abcdef",
        livePost,
        holders: [],
        values: undefined,
        help: {},
        notice: undefined,
    };
}

function thenLabels(config: ThreadConfig, livePost: LivePostView | undefined): readonly string[] {
    return optionLabels(layOutThread(viewOf(config, livePost)).fields, "then");
}

describe("the thread form's Then by state", (): void => {
    it.for<readonly [string, ThreadConfig, LivePostView | undefined, readonly string[]]>([
        ["a running recurring thread", REGULAR_MT, LIVE_POST, RUNNING_RECURRING],
        ["a running thread with a sunset", { ...REGULAR_MT, sunset: true }, LIVE_POST, RUNNING_SUNSET],
        [
            "a running one-off thread",
            { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: 48 },
            LIVE_POST,
            RUNNING_ONE_OFF,
        ],
        ["a paused recurring thread", { ...REGULAR_MT, enabled: false }, LIVE_POST, PAUSED_RECURRING],
        ["a running thread with no live post yet", REGULAR_MT, undefined, RUNNING_NO_LIVE_POST],
        ["an ended thread", { ...REGULAR_MT, enabled: false, ended: true }, undefined, ENDED],
    ])("offers %s its choices", TEST_OPTIONS, ([, config, livePost, labels]): void => {
        expect.assertions(1);

        expect(thenLabels(config, livePost)).toStrictEqual(labels);
    });

    it("submits each choice as the handler reads it", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const ended: ThreadConfig = { ...REGULAR_MT, enabled: false, ended: true };

        expect(optionValues(layOutThread(viewOf(REGULAR_MT, LIVE_POST)).fields, "then")).toStrictEqual([
            "save",
            "preview",
            "save-text",
            "save-live-post-text",
            "save-pause",
            "save-sunset",
            "rotate-now",
            "end-now",
            "delete",
        ]);
        expect(optionValues(layOutThread(viewOf(ended, undefined)).fields, "then")).toStrictEqual([
            "save",
            "preview",
            "save-text",
            "save-start-again",
            "delete",
        ]);
    });

    it("submits a cancelled sunset and a resume as the handler reads them", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const pausedSunset: ThreadConfig = { ...REGULAR_MT, enabled: false, sunset: true };

        expect(optionValues(layOutThread(viewOf(pausedSunset, undefined)).fields, "then")).toStrictEqual([
            "save",
            "preview",
            "save-text",
            "save-resume",
            "save-cancel-sunset",
            "end-now",
            "delete",
        ]);
    });

    it("says which choices save first", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(fieldNamed(layOutThread(viewOf(REGULAR_MT, LIVE_POST)).fields, "then")?.helpText).toBe(
            THREAD_PROMPTS.then,
        );
        expect(THREAD_PROMPTS.then).toBe(
            "Preview saves nothing. Starting, resuming and choices marked asks first require confirmation. The text choices save settings before opening the next form.",
        );
    });
});
