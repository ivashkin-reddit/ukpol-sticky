import { describe, expect, it } from "vitest";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { writesMade } from "../../../../tests/support/writes.js";
import { getThreadStatuses } from "./threadStatus.js";

// The status's view of the hourly refresh check: whether it is scheduled, and what its record of runs holds.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe("getThreadStatuses' hourly refresh check", (): void => {
    it(
        "reads the check's record of runs: its first and latest run, and each hourly run it missed",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const fakes = createFakeRotationPorts();
            fakes.refreshCheckRuns.list.mockResolvedValue([
                new Date("2026-12-07T13:43:13.512Z"),
                new Date("2026-12-07T14:43:14.256Z"),
                new Date("2026-12-07T16:43:13.100Z"),
            ]);

            await expect(getThreadStatuses([], fakes.ports)).resolves.toStrictEqual({
                threads: [],
                hourlyCheck: {
                    scheduled: true,
                    runs: {
                        first: new Date("2026-12-07T13:43:13.512Z"),
                        last: new Date("2026-12-07T16:43:13.100Z"),
                        missed: [new Date("2026-12-07T15:43:14.256Z")],
                    },
                },
            });
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );

    it("shows no record before the check's first recorded run", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeRotationPorts();

        await expect(getThreadStatuses([], fakes.ports)).resolves.toStrictEqual({
            threads: [],
            hourlyCheck: { scheduled: true, runs: undefined },
        });
    });
});
