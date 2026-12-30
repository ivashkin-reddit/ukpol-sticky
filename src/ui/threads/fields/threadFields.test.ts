import { describe, expect, it } from "vitest";
import type { ThreadConfig } from "../../../configuration/index.js";
import { settingsValuesOf, textValuesOf } from "./threadFields.js";
import type { SettingsValues } from "./threadFields.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** A thread with no schedule: it rotates only at its comment cap. */
const UNSCHEDULED: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    slot: 1,
    sticky: true,
    maxComments: 500,
    body: "Body",
};
const REGULAR_MT: ThreadConfig = { ...UNSCHEDULED, frequency: "sundays", postTime: "16:00" };
const SETTINGS: SettingsValues = {
    title: "Weekly megathread",
    frequency: "sundays",
    postTime: "16:00",
    maxComments: 500,
    ageLimit: undefined,
    pin: "1",
    lockOnRefresh: false,
};

describe(settingsValuesOf, (): void => {
    it.for<readonly [string, ThreadConfig, SettingsValues]>([
        [
            "a weekly thread pinned to a slot",
            { ...REGULAR_MT, lockOnRefresh: true },
            { ...SETTINGS, lockOnRefresh: true },
        ],
        [
            "a thread with no schedule that keeps its slot",
            { ...UNSCHEDULED, slot: null },
            { ...SETTINGS, frequency: "comment-cap", postTime: "", pin: "keep" },
        ],
        ["an unpinned thread", { ...REGULAR_MT, slot: null, sticky: false }, { ...SETTINGS, pin: "none" }],
    ])("holds %s as the form shows it", TEST_OPTIONS, ([, config, expected]): void => {
        expect.assertions(1);

        expect(settingsValuesOf(config)).toStrictEqual(expected);
    });
});

describe(textValuesOf, (): void => {
    it("holds no end note or final note as an empty one", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(textValuesOf(REGULAR_MT)).toStrictEqual({ body: "Body", endNote: "", finalNote: "" });
        expect(textValuesOf({ ...REGULAR_MT, endNote: "Continued.", finalNote: "Ended." })).toStrictEqual({
            body: "Body",
            endNote: "Continued.",
            finalNote: "Ended.",
        });
    });
});
