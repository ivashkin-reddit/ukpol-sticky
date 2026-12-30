import { describe, expect, it } from "vitest";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { checkRunningCount } from "./runningCount.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ELEVEN: readonly ThreadConfig[] = Array.from({ length: 11 }, (_unused: unknown, index: number): ThreadConfig => ({
    name: `t${String(index)}`,
    enabled: true,
    title: "T",
    maxComments: 5,
    body: "Body",
}));

describe(checkRunningCount, (): void => {
    it(
        "alerts once while more than ten run, and lets go of the latch at ten",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const fakes = createFakeConfigurationPorts({ storedConfigs: ELEVEN });

            await checkRunningCount(fakes.ports);
            await checkRunningCount(fakes.ports);
            fakes.setStoredConfigs(ELEVEN.slice(1));
            await checkRunningCount(fakes.ports);

            expect(fakes.notifyModerators).toHaveBeenCalledExactlyOnceWith({
                subject: "Sticky Manager is running more than 10 managed threads",
                bodyMarkdown: [
                    "Sticky Manager is running 11 managed threads, more than the 10 it allows. Pause or delete 1 of them in the subreddit's mod menu: Sticky Manager threads.",
                    "Until then, no thread can be added running or resumed.",
                ].join("\n\n"),
            });
            expect(fakes.tooManyRunningAlert.release).toHaveBeenCalledExactlyOnceWith();
            expect(warnSpy).toHaveBeenCalledWith("11 managed threads are running; at most 10 can run.");
        },
    );

    it("counts paused threads out", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({
            storedConfigs: ELEVEN.map((config: ThreadConfig): ThreadConfig => ({
                ...config,
                enabled: config.name !== "t0",
            })),
        });

        await checkRunningCount(fakes.ports);

        expect(fakes.notifyModerators).not.toHaveBeenCalled();
    });

    it("does nothing while the stored list cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({ unreadableList: "not JSON" });

        await checkRunningCount(fakes.ports);

        expect(fakes.tooManyRunningAlert.release).not.toHaveBeenCalled();
    });
});
