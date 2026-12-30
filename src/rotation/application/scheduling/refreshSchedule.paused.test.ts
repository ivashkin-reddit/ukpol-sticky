import { describe, expect, it } from "vitest";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG, DISABLED_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { pauseRefreshes, scheduleNextRefresh } from "./refreshSchedule.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(pauseRefreshes, (): void => {
    it(
        "leaves a newer resume's refresh in place when the pause follow-up arrives late",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { name } = DAILY_CONFIG;
            const fakes = createFakeRotationPorts([DAILY_CONFIG]);
            await pauseRefreshes(name, fakes.ports);

            expect(fakes.refreshJobs.cancelFor).not.toHaveBeenCalled();
            expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
            expect(fakes.refreshStatus.recordNextRefresh).not.toHaveBeenCalled();
        },
    );
});

describe(scheduleNextRefresh, (): void => {
    it(
        "stops a paused thread config's refreshes: its pending refresh is cancelled, none is recorded, nothing forgotten",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const logSpy = silenceConsole("log");
            const fakes = createFakeRotationPorts([DISABLED_CONFIG]);
            fakes.livePosts.all.mockResolvedValue({ "disabled-thread": "t3_paused" });

            await scheduleNextRefresh("disabled-thread", fakes.ports);

            expect(fakes.refreshJobs.cancelFor).toHaveBeenCalledExactlyOnceWith("disabled-thread");
            expect(fakes.refreshStatus.recordNextRefresh).toHaveBeenCalledExactlyOnceWith("disabled-thread", undefined);
            expect(fakes.livePosts.forget).not.toHaveBeenCalled();
            expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "Thread config disabled-thread is paused, so no refresh of it is scheduled.",
            );
        },
    );

    it("forgets a deleted thread config instead, holding its lock", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const fakes = createFakeRotationPorts([]);

        await scheduleNextRefresh("gone-thread", fakes.ports);

        expect(fakes.threadLocks.tryLock).toHaveBeenCalledExactlyOnceWith("gone-thread");
        expect(fakes.appliedThreadConfigs.forget).toHaveBeenCalledExactlyOnceWith(["gone-thread"]);
        expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
    });
});
