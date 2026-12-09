import { describe, expect, it } from "vitest";
import { findEndedCheckFinding, findEndedRefresh, findNextRefresh } from "./refreshRules.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-12-08T10:00:00Z");

describe("findNextRefresh for an ending", (): void => {
    it("schedules the refresh that ends a thread at its due time", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const state = {
            applied: true,
            failed: false,
            hasLivePost: true,
            hasUnfinishedHandover: false,
            dueTime: { at: new Date("2026-12-08T16:05:00Z"), ends: true },
        };

        expect(findNextRefresh(state, NOW)).toStrictEqual({
            at: new Date("2026-12-08T16:05:05Z"),
            reason: "to end it",
        });
    });
});

describe(findEndedCheckFinding, (): void => {
    it(
        "finds an ended thread with a live post or an unfinished ending, and no refresh due soon",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            const none = { hasLivePost: false, hasUnfinishedEnding: false, pendingRunTimes: [] };

            expect(findEndedCheckFinding({ ...none, hasLivePost: true }, NOW)).toStrictEqual({
                kind: "unfinished ending",
            });
            expect(findEndedCheckFinding({ ...none, hasUnfinishedEnding: true }, NOW)).toStrictEqual({
                kind: "unfinished ending",
            });
            expect(findEndedCheckFinding(none, NOW)).toBeUndefined();
        },
    );

    it("leaves an unfinished ending to a refresh of it due within the retry delay", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const pending = {
            hasLivePost: true,
            hasUnfinishedEnding: true,
            pendingRunTimes: [new Date("2026-12-08T10:10:00Z")],
        };

        expect(findEndedCheckFinding(pending, NOW)).toBeUndefined();
    });

    it("still finds an unfinished ending whose only pending refresh is long past its time", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const stuck = {
            hasLivePost: true,
            hasUnfinishedEnding: true,
            pendingRunTimes: [new Date("2026-12-08T09:00:00Z")],
        };

        expect(findEndedCheckFinding(stuck, NOW)).toStrictEqual({ kind: "unfinished ending" });
    });
});

describe(findEndedRefresh, (): void => {
    it(
        "finishes an ending at once, retries one that failed, and has none to schedule after it",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            expect(findEndedRefresh({ failed: false, endingLeft: true }, NOW)).toStrictEqual({
                at: new Date("2026-12-08T10:00:05Z"),
                reason: "to finish its ending",
            });
            expect(findEndedRefresh({ failed: true, endingLeft: true }, NOW)).toStrictEqual({
                at: new Date("2026-12-08T10:15:05Z"),
                reason: "to retry it after a failure",
            });
            expect(findEndedRefresh({ failed: false, endingLeft: false }, NOW)).toBeUndefined();
        },
    );
});
