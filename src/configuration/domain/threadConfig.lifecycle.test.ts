import { describe, expect, it } from "vitest";
import { getSchedule, isOneOff, lifecycleOf } from "./threadConfig.js";
import type { ThreadConfig, ThreadLifecycle } from "./threadConfig.js";
import { checkThreadConfigs } from "./threadConfigChecks.js";

// The lifecycle fields: one-off threads, age limits, final notes, sunsets and ended threads.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ONE_OFF_THREAD: ThreadConfig = {
    name: "budget",
    enabled: true,
    title: "Budget day",
    frequency: "one-off",
    ageLimit: 48,
    body: "Budget discussion",
    finalNote: "This thread has ended.",
};

const RECURRING: ThreadConfig = { name: "daily", enabled: true, title: "Daily", maxComments: 500, body: "Body" };

function reasonFor(config: ThreadConfig): string | undefined {
    const check = checkThreadConfigs([config]);
    return check.kind === "invalid" && check.problem.kind === "invalidValue" ? check.problem.reason : undefined;
}

describe("one-off threads", (): void => {
    it(
        "accepts a one-off thread with an age limit and no comment cap, and gives it no schedule",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            expect(checkThreadConfigs([ONE_OFF_THREAD]).kind).toBe("valid");
            expect(isOneOff(ONE_OFF_THREAD)).toBe(true);
            expect(getSchedule(ONE_OFF_THREAD)).toBeUndefined();
        },
    );

    it.for<readonly [Partial<ThreadConfig>, string]>([
        [{ ageLimit: null, maxComments: null }, "a one-off thread needs an age limit, a comment cap or both"],
        [{ ageLimit: 0 }, "its age limit is not a whole number of hours from 1 to 720"],
        [{ ageLimit: 721 }, "its age limit is not a whole number of hours from 1 to 720"],
        [{ postTime: "16:00" }, "a one-off thread has no post time"],
        [{ sunset: true }, "only a running or paused recurring thread can have a sunset"],
        [{ finalNote: "Go to {{new post}}" }, "its final note has a {{new post}} link, but an ending has no new post"],
    ])("refuses a one-off thread with %j", TEST_OPTIONS, ([change, reason]): void => {
        expect.assertions(1);

        expect(reasonFor({ ...ONE_OFF_THREAD, ...change })).toBe(reason);
    });
});

describe("recurring threads", (): void => {
    // Named by the reason: the long final note would fill the test's name.
    it.for<readonly [string, Partial<ThreadConfig>]>([
        ["it has no comment cap", { maxComments: null }],
        ["only a one-off thread has an age limit", { ageLimit: 24 }],
        ["it is ended, so it cannot be running; start it again instead", { ended: true }],
        ["only a running or paused recurring thread can have a sunset", { enabled: false, ended: true, sunset: true }],
        [
            "its final note is longer than Reddit's limit of 10,000 characters for a comment",
            { finalNote: "x".repeat(10_001) },
        ],
    ])("refuses a recurring thread: %s", TEST_OPTIONS, ([reason, change]): void => {
        expect.assertions(1);

        expect(reasonFor({ ...RECURRING, ...change })).toBe(reason);
    });

    it(
        "accepts a sunset on a running or paused thread, and an ended thread that is not running",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            expect(checkThreadConfigs([{ ...RECURRING, sunset: true }]).kind).toBe("valid");
            expect(checkThreadConfigs([{ ...RECURRING, enabled: false, sunset: true }]).kind).toBe("valid");
            expect(checkThreadConfigs([{ ...RECURRING, enabled: false, ended: true }]).kind).toBe("valid");
        },
    );

    it("accepts every lifecycle field as null, as an empty YAML key reads", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const nulls = { ...RECURRING, ended: null, sunset: null, ageLimit: null, finalNote: null };

        expect(checkThreadConfigs([nulls]).kind).toBe("valid");
    });
});

describe(lifecycleOf, (): void => {
    it.for<readonly [string, ThreadConfig, ThreadLifecycle]>([
        ["a running thread", RECURRING, "running"],
        ["a paused thread", { ...RECURRING, enabled: false }, "paused"],
        ["an ended thread", { ...RECURRING, enabled: false, ended: true }, "ended"],
        ["a thread whose ended key was left empty", { ...RECURRING, enabled: false, ended: null }, "paused"],
        ["an ended thread stored as enabled, which the checks refuse", { ...RECURRING, ended: true }, "ended"],
    ])("takes %s as %s", TEST_OPTIONS, ([, config, lifecycle]): void => {
        expect.assertions(1);

        expect(lifecycleOf(config)).toBe(lifecycle);
    });
});
