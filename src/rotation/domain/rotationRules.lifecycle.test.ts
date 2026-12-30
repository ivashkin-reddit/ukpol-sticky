import { describe, expect, it } from "vitest";
import type { Schedule } from "../../configuration/index.js";
import { findDueAction, findDueTime } from "./rotationRules.js";
import type { DueAction, DueTime, DueTriggers } from "./rotationRules.js";

// What a live post's triggers make due: a recurring thread rotates; a sunset or one-off thread ends.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CREATED = new Date("2026-12-06T16:05:00Z");
const NOW = new Date("2026-12-08T16:10:00Z").getTime();
const DAILY: Schedule = { kind: "daily", hours: 16, minutes: 5 };
const RECURRING: DueTriggers = { schedule: DAILY, commentCap: 500, ageLimit: undefined, onDue: "rotate" };
const SUNSET: DueTriggers = { ...RECURRING, onDue: "sunset" };
const ONE_OFF: DueTriggers = { schedule: undefined, commentCap: 500, ageLimit: 48, onDue: "end" };

function dueFor(triggers: DueTriggers, comments: number, now = NOW): DueAction | undefined {
    return findDueAction({ createdAt: CREATED, numberOfComments: comments }, triggers, now);
}

describe(findDueAction, (): void => {
    it("rotates a recurring thread whose rotation time passed", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(dueFor(RECURRING, 3)).toStrictEqual({
            kind: "rotate",
            reason: { kind: "rotation time", rotationTime: new Date("2026-12-07T16:05:00Z") },
        });
    });

    it("ends a sunset thread at its rotation time, or at its comment cap", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(dueFor(SUNSET, 3)).toStrictEqual({ kind: "end", reason: { kind: "rotationTime" } });
        expect(dueFor(SUNSET, 500, CREATED.getTime() + 1)).toStrictEqual({
            kind: "end",
            reason: { kind: "commentCap", commentCap: 500, sunset: true },
        });
    });

    it("leaves a sunset thread alone while nothing is due", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(dueFor(SUNSET, 3, CREATED.getTime() + 1)).toBeUndefined();
    });

    it("ends a one-off thread at its age limit, or at its comment cap first", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(dueFor(ONE_OFF, 3)).toStrictEqual({ kind: "end", reason: { kind: "ageLimit", hours: 48 } });
        expect(dueFor(ONE_OFF, 500, CREATED.getTime() + 1)).toStrictEqual({
            kind: "end",
            reason: { kind: "commentCap", commentCap: 500, sunset: false },
        });
        expect(dueFor(ONE_OFF, 3, CREATED.getTime() + 1)).toBeUndefined();
    });

    it("ends a one-off thread exactly at its age limit, and not a moment before", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const atLimit = new Date("2026-12-08T16:05:00Z").getTime();

        expect(dueFor(ONE_OFF, 3, atLimit)).toStrictEqual({ kind: "end", reason: { kind: "ageLimit", hours: 48 } });
        expect(dueFor(ONE_OFF, 3, atLimit - 1)).toBeUndefined();
    });

    it("never ends a one-off thread at a comment cap it does not have", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(dueFor({ ...ONE_OFF, commentCap: undefined }, 5000, CREATED.getTime() + 1)).toBeUndefined();
    });
});

describe(findDueTime, (): void => {
    it.for<readonly [string, DueTriggers, DueTime | undefined]>([
        ["a recurring thread", RECURRING, { at: new Date("2026-12-07T16:05:00Z"), ends: false }],
        ["a sunset thread", SUNSET, { at: new Date("2026-12-07T16:05:00Z"), ends: true }],
        ["a one-off thread", ONE_OFF, { at: new Date("2026-12-08T16:05:00Z"), ends: true }],
        ["a one-off thread with no age limit", { ...ONE_OFF, ageLimit: undefined }, undefined],
        ["a thread with no schedule", { ...RECURRING, schedule: undefined }, undefined],
    ])("finds when %s is next due by time", TEST_OPTIONS, ([, triggers, due]): void => {
        expect.assertions(1);

        expect(findDueTime(CREATED, triggers)).toStrictEqual(due);
    });
});
