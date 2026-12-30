import { describe, expect, it } from "vitest";
import { readSettings, submittedSettings } from "./threadSettings.js";
import type { SettingsEvent, SettingsRead } from "./threadSettings.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const EVENT: SettingsEvent = {
    title: "Weekly",
    frequency: "sundays",
    postTime: "16:00",
    maxComments: 500,
    ageLimit: undefined,
    pin: "none",
    lockOnRefresh: false,
};

const NOT_OFFERED: SettingsRead = {
    kind: "invalid",
    help: {},
    notice: "Some choices were not ones this form offers. Check them and save again.",
};

describe(readSettings, (): void => {
    it.for<readonly [string, Partial<SettingsEvent>, SettingsRead]>([
        [
            "a schedule, no pin and no lock",
            {},
            { kind: "read", settings: { title: "Weekly", maxComments: 500, frequency: "sundays", postTime: "16:00" } },
        ],
        [
            "a schedule with no post time, which the checks refuse",
            { frequency: "daily", postTime: "" },
            { kind: "read", settings: { title: "Weekly", maxComments: 500, frequency: "daily" } },
        ],
        [
            "only the comment cap, its post time ignored",
            { frequency: "comment-cap" },
            { kind: "read", settings: { title: "Weekly", maxComments: 500 } },
        ],
        [
            "the last live post's slot and the lock",
            { pin: "keep", lockOnRefresh: true },
            {
                kind: "read",
                settings: {
                    title: "Weekly",
                    maxComments: 500,
                    frequency: "sundays",
                    postTime: "16:00",
                    sticky: true,
                    lockOnRefresh: true,
                },
            },
        ],
        [
            "a slot",
            { pin: "6" },
            {
                kind: "read",
                settings: {
                    title: "Weekly",
                    maxComments: 500,
                    frequency: "sundays",
                    postTime: "16:00",
                    slot: 6,
                    sticky: true,
                },
            },
        ],
        [
            "an empty title, which the checks refuse",
            { title: undefined },
            { kind: "read", settings: { title: "", maxComments: 500, frequency: "sundays", postTime: "16:00" } },
        ],
        ["a frequency it never offers", { frequency: "hourly" }, NOT_OFFERED],
        ["no frequency", { frequency: undefined }, NOT_OFFERED],
        ["slot 7", { pin: "7" }, NOT_OFFERED],
        ["slot 03", { pin: "03" }, NOT_OFFERED],
        ["slot 0", { pin: "0" }, NOT_OFFERED],
        ["no pin", { pin: undefined }, NOT_OFFERED],
        [
            "a fractional cap",
            { maxComments: 2.5 },
            { kind: "invalid", help: { maxComments: "Set a whole number of comments, 1 or more." }, notice: undefined },
        ],
        [
            "a cap of 0",
            { maxComments: 0 },
            { kind: "invalid", help: { maxComments: "Set a whole number of comments, 1 or more." }, notice: undefined },
        ],
    ])("reads %s", TEST_OPTIONS, ([, fields, expected]): void => {
        expect.assertions(1);

        expect(readSettings({ ...EVENT, ...fields })).toStrictEqual(expected);
    });
});

describe(submittedSettings, (): void => {
    it("keeps the submitted values, a missing choice shown as the form's first", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            submittedSettings({
                title: undefined,
                frequency: undefined,
                postTime: undefined,
                maxComments: undefined,
                ageLimit: undefined,
                pin: undefined,
                lockOnRefresh: undefined,
            }),
        ).toStrictEqual({
            title: "",
            frequency: "comment-cap",
            postTime: "",
            maxComments: undefined,
            ageLimit: undefined,
            pin: "none",
            lockOnRefresh: false,
        });
    });
});
