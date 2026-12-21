import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { checkRefreshes } from "./refreshCheck.js";

// The hourly refresh check and the lifecycle: an age limit makes a live post due by time, as a schedule does, and an
// ended thread is checked until its ending is finished.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ONE_OFF: ThreadConfig = {
    ...DAILY_CONFIG,
    name: "budget",
    frequency: "one-off",
    postTime: null,
    ageLimit: 48,
};

describe("checkRefreshes and one-off threads", (): void => {
    it(
        "requests a refresh of a one-off thread whose age limit makes it due, with none pending",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeTime("2026-04-21T10:43:00Z");
            silenceConsole("log");
            const errorSpy = silenceConsole("error");
            const fakes = createFakeRotationPorts([ONE_OFF]);
            fakes.livePosts.all.mockResolvedValue({ budget: "t3_budget" });
            fakes.refreshJobs.pending.mockResolvedValue([]);

            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(
                "budget",
                new Date("2026-04-21T10:43:01.000Z"),
            );
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                "Requested a refresh of thread config budget: no refresh of it was pending.",
            );
        },
    );

    it("leaves a one-off thread with only a comment cap and none pending", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime("2026-04-21T10:43:00Z");
        silenceConsole("log");
        const fakes = createFakeRotationPorts([{ ...ONE_OFF, ageLimit: null }]);
        fakes.livePosts.all.mockResolvedValue({ budget: "t3_budget" });
        fakes.refreshJobs.pending.mockResolvedValue([]);

        await checkRefreshes(fakes.ports);

        expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
    });

    it(
        "requests a refresh of an ended thread that still has a live post, none pending",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeTime("2026-04-21T10:43:00Z");
            silenceConsole("log");
            const errorSpy = silenceConsole("error");
            const ended: ThreadConfig = { ...DAILY_CONFIG, enabled: false, ended: true };
            const fakes = createFakeRotationPorts([ended]);
            fakes.livePosts.all.mockResolvedValue({ [ended.name]: "t3_daily" });
            fakes.refreshJobs.pending.mockResolvedValue([]);

            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor.mock.lastCall?.[0]).toBe(ended.name);
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                `Requested a refresh of thread config ${ended.name}: its ending is unfinished, and no retry of it was pending.`,
            );
        },
    );

    it("leaves an ended thread whose ending finished, and a paused thread", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime("2026-04-21T10:43:00Z");
        silenceConsole("log");
        const ended: ThreadConfig = { ...DAILY_CONFIG, enabled: false, ended: true };
        const paused: ThreadConfig = { ...DAILY_CONFIG, name: "paused", enabled: false };
        const fakes = createFakeRotationPorts([ended, paused]);
        fakes.livePosts.all.mockResolvedValue({ paused: "t3_paused" });
        fakes.refreshJobs.pending.mockResolvedValue([]);

        await checkRefreshes(fakes.ports);

        expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
    });
});

describe("checkRefreshes and an ending recorded before its thread changed", (): void => {
    it.for<readonly [string, ThreadConfig]>([
        ["started again", { ...ONE_OFF, enabled: true }],
        ["paused", { ...ONE_OFF, enabled: false }],
    ])(
        "requests a refresh of a thread %s with an unfinished ending",
        TEST_OPTIONS,
        async ([, config]): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:43:00Z");
            silenceConsole("log");
            silenceConsole("error");
            const fakes = createFakeRotationPorts([config]);
            fakes.livePosts.all.mockResolvedValue({ budget: "t3_budget" });
            fakes.livePosts.endings.mockResolvedValue({ budget: { postId: "t3_budget", finalNote: "" } });
            fakes.refreshJobs.pending.mockResolvedValue([]);

            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(
                "budget",
                new Date("2026-04-21T10:43:01.000Z"),
            );
        },
    );

    it("leaves a paused thread with no unfinished ending alone", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime("2026-04-21T10:43:00Z");
        silenceConsole("log");
        const fakes = createFakeRotationPorts([{ ...ONE_OFF, enabled: false }]);
        fakes.livePosts.all.mockResolvedValue({ budget: "t3_budget" });
        fakes.refreshJobs.pending.mockResolvedValue([]);

        await checkRefreshes(fakes.ports);

        expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
    });
});
