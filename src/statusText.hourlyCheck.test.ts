import { describe, expect, it } from "vitest";
import { describeHourlyCheck } from "./statusText.js";

// The status's hourly refresh check field: whether it is scheduled, when it last ran, and what its record shows missed.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-12-07T17:00:00Z");
const FIRST = new Date("2026-12-07T13:43:13.512Z");
const LAST = new Date("2026-12-07T16:43:13.100Z");

describe(describeHourlyCheck, (): void => {
    it("says when it last ran, and that it missed no run since its record began", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(describeHourlyCheck({ scheduled: true, runs: { first: FIRST, last: LAST, missed: [] } }, NOW)).toBe(
            "Last ran 2026-12-07 16:43 UTC (17 minutes ago). No hourly run missed since 2026-12-07 13:43 UTC.",
        );
    });

    it("counts the hourly runs it missed, naming when the latest was due", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const latest = new Date("2026-12-07T15:43:14.256Z");
        const missed = [new Date("2026-12-07T14:43:13.512Z"), latest];

        expect(
            describeHourlyCheck({ scheduled: true, runs: { first: FIRST, last: LAST, missed: [latest] } }, NOW),
        ).toBe(
            "Last ran 2026-12-07 16:43 UTC (17 minutes ago). 1 hourly run missed since 2026-12-07 13:43 UTC, the latest due about 2026-12-07 15:43 UTC.",
        );
        expect(describeHourlyCheck({ scheduled: true, runs: { first: FIRST, last: LAST, missed } }, NOW)).toBe(
            "Last ran 2026-12-07 16:43 UTC (17 minutes ago). 2 hourly runs missed since 2026-12-07 13:43 UTC, the latest due about 2026-12-07 15:43 UTC.",
        );
    });

    it("says when it has no recorded run yet, and when it is not scheduled", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(describeHourlyCheck({ scheduled: true, runs: undefined }, NOW)).toBe("No run recorded yet.");
        expect(describeHourlyCheck({ scheduled: false, runs: { first: FIRST, last: LAST, missed: [] } }, NOW)).toBe(
            "Not scheduled; the next refresh starts it again. Last ran 2026-12-07 16:43 UTC (17 minutes ago). No hourly run missed since 2026-12-07 13:43 UTC.",
        );
    });
});
