import { describe, expect, it } from "vitest";
import { readSettings } from "./threadSettings.js";
import type { SettingsEvent } from "./threadSettings.js";
import { CAP_HELP } from "./threadText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SUBMITTED: SettingsEvent = {
    title: "Budget day",
    frequency: "one-off",
    postTime: "16:00",
    maxComments: undefined,
    ageLimit: 48,
    pin: "none",
    lockOnRefresh: false,
};

describe("readSettings' one-off threads", (): void => {
    it(
        "reads a one-off thread with an age limit and no comment cap, dropping the post time",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            expect(readSettings(SUBMITTED)).toStrictEqual({
                kind: "read",
                settings: { title: "Budget day", frequency: "one-off", ageLimit: 48 },
            });
        },
    );

    it("reads a one-off thread's comment cap when it has one", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readSettings({ ...SUBMITTED, maxComments: 900, ageLimit: undefined })).toStrictEqual({
            kind: "read",
            settings: { title: "Budget day", frequency: "one-off", maxComments: 900 },
        });
    });

    it("drops an age limit for any other frequency", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readSettings({ ...SUBMITTED, frequency: "daily", maxComments: 500 })).toStrictEqual({
            kind: "read",
            settings: { title: "Budget day", frequency: "daily", postTime: "16:00", maxComments: 500 },
        });
    });

    it("still asks a recurring thread for its comment cap", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readSettings({ ...SUBMITTED, frequency: "daily" })).toStrictEqual({
            kind: "invalid",
            help: { maxComments: CAP_HELP },
            notice: undefined,
        });
    });

    it("leaves an age limit out of range to the checks, which word it beside the field", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readSettings({ ...SUBMITTED, ageLimit: 0 })).toStrictEqual({
            kind: "read",
            settings: { title: "Budget day", frequency: "one-off", ageLimit: 0 },
        });
    });
});
