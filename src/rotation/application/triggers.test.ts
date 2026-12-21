import { describe, expect, it } from "vitest";
import type { ThreadConfig } from "../../configuration/index.js";
import { triggersOf } from "./triggers.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const DAILY: ThreadConfig = {
    name: "daily",
    enabled: true,
    title: "Daily",
    frequency: "daily",
    postTime: "16:05",
    maxComments: 500,
    body: "Body",
};

describe(triggersOf, (): void => {
    it(
        "rotates a recurring thread, ends a sunset one, and ends a one-off thread at its limits",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            const schedule = { kind: "daily", hours: 16, minutes: 5 };

            expect(triggersOf(DAILY)).toStrictEqual({
                schedule,
                commentCap: 500,
                ageLimit: undefined,
                onDue: "rotate",
            });
            expect(triggersOf({ ...DAILY, sunset: true })).toStrictEqual({
                schedule,
                commentCap: 500,
                ageLimit: undefined,
                onDue: "sunset",
            });
            expect(
                triggersOf({ ...DAILY, frequency: "one-off", postTime: null, maxComments: null, ageLimit: 48 }),
            ).toStrictEqual({ schedule: undefined, commentCap: undefined, ageLimit: 48, onDue: "end" });
        },
    );
});
