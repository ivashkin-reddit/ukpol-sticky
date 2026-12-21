import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG, dailyPost } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { scheduleNextRefresh } from "./refreshSchedule.js";

// The next refresh of a thread that ends: at its rotation time with a sunset, or at a one-off thread's age limit.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** Fakes over `config`, whose live post t3_daily was published at 2026-04-21 05:00. */
function threadOf(config: ThreadConfig): FakeRotationPorts {
    const fakes = createFakeRotationPorts([config]);
    fakes.livePosts.get.mockResolvedValue("t3_daily");
    fakes.posts.get.mockResolvedValue(dailyPost("t3_daily").post);
    return fakes;
}

describe("scheduleNextRefresh for an ending", (): void => {
    it.for<readonly [string, ThreadConfig, string]>([
        ["a sunset thread at its rotation time", { ...DAILY_CONFIG, sunset: true }, "2026-04-21T12:30:05.000Z"],
        [
            "a one-off thread at its age limit",
            { ...DAILY_CONFIG, frequency: "one-off", postTime: null, ageLimit: 48 },
            "2026-04-23T05:00:05.000Z",
        ],
    ])("schedules the refresh that ends %s", TEST_OPTIONS, async ([, config, at]): Promise<void> => {
        expect.assertions(2);

        freezeTime("2026-04-21T10:00:00Z");
        silenceConsole("log");
        const fakes = threadOf(config);

        await scheduleNextRefresh("daily-thread", fakes.ports);

        expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith("daily-thread", new Date(at));
        expect(fakes.refreshStatus.recordNextRefresh).toHaveBeenCalledExactlyOnceWith("daily-thread", {
            at: new Date(at),
            reason: "to end it",
        });
    });

    it(
        "reads no live post for a one-off thread with only a comment cap, which ends it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            freezeTime("2026-04-21T10:00:00Z");
            const logSpy = silenceConsole("log");
            const fakes = threadOf({ ...DAILY_CONFIG, frequency: "one-off", postTime: null });

            await scheduleNextRefresh("daily-thread", fakes.ports);

            expect(fakes.posts.get).not.toHaveBeenCalled();
            expect(fakes.refreshStatus.recordNextRefresh).toHaveBeenCalledExactlyOnceWith("daily-thread", undefined);
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "Thread config daily-thread has no schedule, so only its comment cap ends it.",
            );
        },
    );
});
