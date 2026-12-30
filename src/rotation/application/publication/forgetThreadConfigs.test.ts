import { describe, expect, it } from "vitest";
import { createFakeRotationPorts, PENDING_REFRESH_AT } from "../../../../tests/support/fakeRotationPorts.js";
import { DISABLED_CONFIG, STICKY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { forgetRemovedThreadConfigs, forgetThreadConfigs } from "./forgetThreadConfigs.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(forgetThreadConfigs, (): void => {
    it(
        "forgets each thread config's live post holding its lock, and returns the names forgotten",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const logSpy = silenceConsole("log");
            const fakes = createFakeRotationPorts();
            fakes.livePosts.all.mockResolvedValue({ alpha: "t3_alpha", beta: "t3_beta" });

            await expect(forgetThreadConfigs(["alpha", "gamma"], fakes.ports)).resolves.toStrictEqual([
                "alpha",
                "gamma",
            ]);
            expect(fakes.livePosts.forget.mock.calls).toStrictEqual([
                [["alpha"], ["t3_alpha"]],
                [["gamma"], []],
            ]);
            expect(fakes.threadLocks.tryLock.mock.calls).toStrictEqual([["alpha"], ["gamma"]]);
            expect(fakes.threadLocks.unlock.mock.calls).toStrictEqual([["alpha"], ["gamma"]]);
            expect(logSpy.mock.calls).toStrictEqual([
                ["Forgot deleted thread config alpha; its live post t3_alpha stays as it is."],
                ["Forgot deleted thread config gamma; it had no live post."],
            ]);
        },
    );

    it(
        "forgets the thread configs' applied versions, status, alert latches and pending refreshes",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const fakes = createFakeRotationPorts();

            await forgetThreadConfigs(["alpha", "gamma"], fakes.ports);

            expect(fakes.appliedThreadConfigs.forget.mock.calls).toStrictEqual([[["alpha"]], [["gamma"]]]);
            expect(fakes.refreshStatus.forget.mock.calls).toStrictEqual([[["alpha"]], [["gamma"]]]);
            expect(fakes.threadFailureAlert("gamma").release).toHaveBeenCalledExactlyOnceWith();
            expect(fakes.refreshJobs.cancelFor.mock.calls).toStrictEqual([["alpha"], ["gamma"]]);
        },
    );

    it("does nothing for no thread configs", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeRotationPorts();
        await forgetThreadConfigs([], fakes.ports);

        expect(fakes.livePosts.forget).not.toHaveBeenCalled();
    });

    it("leaves a thread config whose lock another invocation holds", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const fakes = createFakeRotationPorts();
        fakes.threadLocks.tryLock.mockResolvedValue(false);

        await expect(forgetThreadConfigs(["busy-thread"], fakes.ports)).resolves.toStrictEqual([]);
        expect(fakes.livePosts.forget).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "Left deleted thread config busy-thread for the next refresh check: a refresh of it holds its lock.",
        );
    });

    it("releases the lock when forgetting fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeRotationPorts();
        const redisError = new Error("redis unavailable");
        fakes.livePosts.forget.mockRejectedValue(redisError);

        await expect(forgetThreadConfigs(["alpha"], fakes.ports)).rejects.toThrow(redisError);
        expect(fakes.threadLocks.unlock).toHaveBeenCalledExactlyOnceWith("alpha");
    });
});

describe(forgetRemovedThreadConfigs, (): void => {
    it(
        "forgets every thread config recorded but deleted, keeps paused ones, and logs which",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const logSpy = silenceConsole("log");
            const fakes = createFakeRotationPorts([STICKY_CONFIG, DISABLED_CONFIG]);
            fakes.livePosts.configNames.mockResolvedValue(["sticky-thread", "stale-thread"]);
            fakes.refreshJobs.pending.mockResolvedValue([
                { configName: "disabled-thread", runAt: PENDING_REFRESH_AT },
                { configName: "sticky-thread", runAt: PENDING_REFRESH_AT },
                { configName: undefined, runAt: PENDING_REFRESH_AT },
            ]);

            await forgetRemovedThreadConfigs(fakes.ports);

            expect(fakes.appliedThreadConfigs.forget).toHaveBeenCalledExactlyOnceWith(["stale-thread"]);
            expect(logSpy.mock.calls).toStrictEqual([
                ["Forgetting deleted thread configs: stale-thread."],
                ["Forgot deleted thread config stale-thread; it had no live post."],
            ]);
        },
    );

    it(
        "reads the stored thread configs after the recorded names, so one added in between is kept",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const fakes = createFakeRotationPorts([STICKY_CONFIG]);

            await forgetRemovedThreadConfigs(fakes.ports);

            expect(fakes.threadConfigs).toHaveBeenCalledAfter(fakes.refreshJobs.pending);
            expect(fakes.appliedThreadConfigs.forget).not.toHaveBeenCalled();
        },
    );
});
