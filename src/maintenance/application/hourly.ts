import type { BackupOutcome } from "../../configuration/index.js";

type Step = readonly [string, () => Promise<void> | Promise<BackupOutcome> | Promise<"finished" | "failed">];

export interface HourlyChecks {
    readonly record: () => Promise<void>;
    readonly prune: () => Promise<void>;
    readonly migrate: () => Promise<"finished" | "failed">;
    readonly refresh: () => Promise<void>;
    readonly backup: () => Promise<BackupOutcome>;
    readonly count: () => Promise<void>;
    readonly complete: () => Promise<void>;
}

async function attempt([name, run]: Step): Promise<readonly unknown[]> {
    try {
        const result = await run();
        if (result === "failed" || result === "unreadable") {
            throw new Error(`Hourly step could not ${name} (${result}).`);
        }
        return [];
    } catch (error: unknown) {
        console.error(`The refresh check could not ${name}:`, error);
        return [error];
    }
}

/** Each step must have its turn even after an earlier failure. Only an entirely successful run advances completion. */
export async function runHourly(checks: HourlyChecks): Promise<void> {
    const steps: readonly Step[] = [
        ["record its run", checks.record],
        ["prune change history and retry deletion cleanup", checks.prune],
        ["finish the upgrade", checks.migrate],
        ["check the refreshes", checks.refresh],
        ["catch up the backup page", checks.backup],
        ["check the number of running threads", checks.count],
    ];
    const failures = await steps.reduce<Promise<readonly unknown[]>>(
        async (prior: Readonly<Promise<readonly unknown[]>>, step: Step): Promise<readonly unknown[]> => [
            ...(await prior),
            ...(await attempt(step)),
        ],
        Promise.resolve([]),
    );
    if (failures.length > 0) {
        throw new AggregateError(failures, `The refresh check failed in ${String(failures.length)} of its steps.`);
    }
    await checks.complete();
}
