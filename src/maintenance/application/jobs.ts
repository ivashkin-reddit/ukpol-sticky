import type { Migration } from "../../configuration/index.js";
import type { Maintenance } from "../ports.js";
import { runHourly } from "./hourly.js";
// Why a refresh of every thread config is requested, as its log line ends.
const PRE_UPGRADE_JOB = "a refresh scheduled before the upgrade";

/** The migrations, in the order they run: what each upgrade still has to do to stored state. */
function migrationsFor(context: Maintenance): readonly Migration[] {
    return [
        {
            id: "refresh-records-per-thread",
            run: context.migrateRecords,
        },
        {
            id: "retire-config-page",
            run: context.retirePage,
        },
    ];
}

export interface Jobs {
    readonly install: () => Promise<void>;
    readonly upgrade: () => Promise<void>;
    readonly hourly: () => Promise<void>;
    readonly refresh: (name: string | undefined) => Promise<void>;
    readonly backup: () => Promise<void>;
}

export function createJobs(context: Maintenance): Jobs {
    const migrations = migrationsFor(context);
    return {
        // A new install records migrations without applying any wiki content.
        install: async (): Promise<void> => {
            await context.installCheck();
            await context.recordMigrations(migrations);
        },
        // Ensure the hourly retry is scheduled before migrating refresh records or scheduling threads.
        upgrade: async (): Promise<void> => {
            const release = await context.claimUpgrade();
            if (release === undefined) {
                console.log(
                    "An upgrade is already running. Leaving migrations and scheduled refreshes to that delivery.",
                );
                return;
            }
            try {
                await context.installCheck();
                await context.runMigrations(migrations);
                await context.scheduleAll();
            } finally {
                await release();
            }
        },
        refresh: async (name: string | undefined): Promise<void> => {
            await (name === undefined ? context.requestAll(PRE_UPGRADE_JOB) : context.refresh(name));
        },
        backup: context.writeBackup,
        hourly: async (): Promise<void> => {
            await runHourly({
                ...context.checks,
                migrate: async (): Promise<"failed" | "finished"> => await context.runMigrations(migrations),
            });
        },
    };
}
