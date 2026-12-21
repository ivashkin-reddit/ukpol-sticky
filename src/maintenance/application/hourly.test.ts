import { describe, it, expect, vi } from "vitest";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import { runHourly } from "./hourly.js";
import type { HourlyChecks } from "./hourly.js";

const OPTIONS = { timeout: 1000 };
const STEPS = ["record", "prune", "migrate", "refresh", "backup", "count"] as const;
type Name = (typeof STEPS)[number];

function checks(fault: Name | undefined, record: (name: Name) => void): HourlyChecks {
    async function step(name: Name): Promise<void> {
        record(name);
        if (name === fault) {
            throw new Error(name);
        }
        await Promise.resolve();
    }
    return {
        record: async (): Promise<void> => {
            await step("record");
        },
        prune: async (): Promise<void> => {
            await step("prune");
        },
        migrate: async (): Promise<"finished"> => {
            await step("migrate");
            return "finished";
        },
        refresh: async (): Promise<void> => {
            await step("refresh");
        },
        backup: async (): Promise<"written"> => {
            await step("backup");
            return "written";
        },
        count: async (): Promise<void> => {
            await step("count");
        },
        complete: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };
}

describe(runHourly, (): void => {
    it.for(STEPS)("still attempts all steps when %s fails", OPTIONS, async (name): Promise<void> => {
        expect.assertions(3);

        silenceConsole("error");
        const seen: string[] = [];
        const jobs = checks(name, (reported: Name): void => {
            seen.push(reported);
        });

        await expect(runHourly(jobs)).rejects.toThrow(AggregateError);
        expect(seen).toStrictEqual(STEPS);
        expect(jobs.complete).not.toHaveBeenCalled();
    });

    it(
        "does not count a returned migration failure or unreadable backup as a completed check",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("error");
            const jobs = checks(undefined, vi.fn<(name: Name) => void>());

            await expect(
                runHourly({
                    ...jobs,
                    migrate: async (): Promise<"failed"> => await Promise.resolve("failed"),
                    backup: async (): Promise<"unreadable"> => await Promise.resolve("unreadable"),
                }),
            ).rejects.toThrow("The refresh check failed in 2 of its steps.");
            expect(jobs.complete).not.toHaveBeenCalled();
        },
    );
});
