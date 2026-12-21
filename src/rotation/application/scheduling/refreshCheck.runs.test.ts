import { describe, expect, it } from "vitest";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { recordRefreshCheckRun } from "./refreshCheck.js";

// The refresh check's record of its runs: each run is recorded, so stored state shows it even when the log stream drops
// its lines, and a run missed since the one before is named in a warning.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-12-07T16:43:13.100Z");

describe(recordRefreshCheckRun, (): void => {
    it(
        "records the run, keeping the last eight days, and warns of nothing first",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const fakes = createFakeRotationPorts();

            await recordRefreshCheckRun(fakes.ports, NOW);

            expect(fakes.refreshCheckRuns.record).toHaveBeenCalledExactlyOnceWith(
                NOW,
                new Date("2026-11-29T16:43:13.100Z"),
            );
            await expect(fakes.ports.refreshCheckRuns.list()).resolves.toStrictEqual([NOW]);
            expect(warnSpy).not.toHaveBeenCalled();
        },
    );

    it("warns of nothing an hour after the run before", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const warnSpy = silenceConsole("warn");
        const fakes = createFakeRotationPorts();
        fakes.refreshCheckRuns.list.mockResolvedValue([new Date("2026-12-07T15:43:13.904Z")]);

        await recordRefreshCheckRun(fakes.ports, NOW);

        expect(warnSpy).not.toHaveBeenCalled();
    });

    it(
        "warns of the hourly run missed since the run before, naming both times",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const warnSpy = silenceConsole("warn");
            const fakes = createFakeRotationPorts();
            fakes.refreshCheckRuns.list.mockResolvedValue([
                new Date("2026-12-07T13:43:13.512Z"),
                new Date("2026-12-07T14:43:14.256Z"),
            ]);

            await recordRefreshCheckRun(fakes.ports, NOW);

            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "The refresh check missed 1 hourly run since its previous run at 2026-12-07T14:43:14.256Z: due about 2026-12-07T15:43:14.256Z.",
            );
        },
    );

    it(
        "warns of several hourly runs missed in one line, naming the first and last due",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const warnSpy = silenceConsole("warn");
            const fakes = createFakeRotationPorts();
            fakes.refreshCheckRuns.list.mockResolvedValue([new Date("2026-12-06T16:43:13.100Z")]);

            await recordRefreshCheckRun(fakes.ports, NOW);

            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "The refresh check missed 23 hourly runs since its previous run at 2026-12-06T16:43:13.100Z: due about 2026-12-06T17:43:13.100Z to 2026-12-07T15:43:13.100Z.",
            );
        },
    );
});
