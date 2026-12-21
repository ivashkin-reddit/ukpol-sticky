import { describe, expect, it } from "vitest";
import { REGULAR_MT } from "../../../../tests/support/threadsWorld.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { describeThreadLine } from "./threadText.js";

// The threads form's lines: whether each thread runs, is paused or ended, and its sunset or one-off limits.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(describeThreadLine, (): void => {
    it.for<readonly [string, ThreadConfig, string]>([
        ["a running thread", REGULAR_MT, "regular-mt: running, Sundays 16:00 UTC, slot 1"],
        [
            "a running thread with a sunset",
            { ...REGULAR_MT, sunset: true },
            "regular-mt: running, Sundays 16:00 UTC, slot 1, sunset: ends at its next rotation",
        ],
        [
            "a paused thread with a sunset",
            { ...REGULAR_MT, enabled: false, sunset: true },
            "regular-mt: paused, sunset: ends at its next rotation",
        ],
        [
            "a one-off thread with both limits",
            { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: 48, maxComments: 500 },
            "regular-mt: running, one-off: ends 48 hours after its post or at 500 comments, slot 1",
        ],
        [
            "a one-off thread with an age limit only",
            { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: 48, maxComments: null },
            "regular-mt: running, one-off: ends 48 hours after its post, slot 1",
        ],
        [
            "a one-off thread with a comment cap only",
            { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: null, maxComments: 500 },
            "regular-mt: running, one-off: ends at 500 comments, slot 1",
        ],
        ["an ended thread", { ...REGULAR_MT, enabled: false, ended: true }, "regular-mt: ended"],
    ])("describes %s", TEST_OPTIONS, ([, config, line]): void => {
        expect.assertions(1);

        expect(describeThreadLine(config)).toBe(line);
    });
});
