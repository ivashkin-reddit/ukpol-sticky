import { describe, expect, it } from "vitest";
import { freezeTime } from "../../tests/support/fakeClock.js";
import { createFakeRotationPorts } from "../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import type { ThreadConfig } from "../configuration/index.js";
import { checkRefreshes } from "./refreshCheck.js";

// The hourly refresh check and one-off threads: an age limit makes a live post due by time, as a schedule does.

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
});
