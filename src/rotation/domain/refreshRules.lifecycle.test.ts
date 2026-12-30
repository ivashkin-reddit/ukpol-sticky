import { describe, expect, it } from "vitest";
import {
    findEndedCheckFinding,
    findInactiveRefresh,
    findNextRefresh,
    findSubjectCheckFinding,
} from "./refreshRules.js";
import type { CheckFinding, CheckSubject, ThreadCheckState } from "./refreshRules.js";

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

describe(findInactiveRefresh, (): void => {
    it(
        "finishes an ending at once, retries one that failed, and has none to schedule after it",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(4);

            expect(findInactiveRefresh({ failed: false, work: "handover" }, NOW)).toStrictEqual({
                at: new Date("2026-12-08T10:00:05Z"),
                reason: "to finish its handover",
            });
            expect(findInactiveRefresh({ failed: false, work: "ending" }, NOW)).toStrictEqual({
                at: new Date("2026-12-08T10:00:05Z"),
                reason: "to finish its ending",
            });
            expect(findInactiveRefresh({ failed: true, work: "ending" }, NOW)).toStrictEqual({
                at: new Date("2026-12-08T10:15:05Z"),
                reason: "to retry it after a failure",
            });
            expect(findInactiveRefresh({ failed: false, work: undefined }, NOW)).toBeUndefined();
        },
    );
});

/** A running thread config the check finds on track: applied, with a live post and its refresh pending in time. */
const ON_TRACK: ThreadCheckState = {
    applied: true,
    hasLivePost: true,
    hasUnfinishedHandover: false,
    hasUnfinishedEnding: false,
    hasDueTime: true,
    pendingRunTimes: [new Date("2026-12-08T16:05:05Z")],
};
/** A retry due within the retry delay. */
const RETRY_PENDING = [new Date("2026-12-08T10:10:00Z")];

describe(findSubjectCheckFinding, (): void => {
    it.for<readonly [string, CheckSubject, CheckFinding | undefined]>([
        ["a running thread on track", { lifecycle: "running", state: ON_TRACK }, undefined],
        [
            "a running thread with an ending recorded before it was started again",
            { lifecycle: "running", state: { ...ON_TRACK, hasUnfinishedEnding: true } },
            { kind: "unfinished ending" },
        ],
        [
            "a running thread with such an ending, and a retry pending",
            { lifecycle: "running", state: { ...ON_TRACK, hasUnfinishedEnding: true, pendingRunTimes: RETRY_PENDING } },
            undefined,
        ],
        [
            "a paused thread keeping its live post",
            { lifecycle: "paused", state: { hasLivePost: true, hasUnfinishedEnding: false, pendingRunTimes: [] } },
            undefined,
        ],
        [
            "a paused thread with an ending recorded before it was paused",
            { lifecycle: "paused", state: { hasLivePost: true, hasUnfinishedEnding: true, pendingRunTimes: [] } },
            { kind: "unfinished ending" },
        ],
        [
            "an ended thread still holding its live post",
            { lifecycle: "ended", state: { hasLivePost: true, hasUnfinishedEnding: false, pendingRunTimes: [] } },
            { kind: "unfinished ending" },
        ],
        [
            "an ended thread whose ending is done",
            { lifecycle: "ended", state: { hasLivePost: false, hasUnfinishedEnding: false, pendingRunTimes: [] } },
            undefined,
        ],
    ])("decides for %s", TEST_OPTIONS, ([, subject, finding]): void => {
        expect.assertions(1);

        expect(findSubjectCheckFinding(subject, NOW)).toStrictEqual(finding);
    });
});
