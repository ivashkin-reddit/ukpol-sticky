import {
    catchUpBackup,
    checkRunningCount,
    recordEveryMigration,
    retireConfigPage,
    runMigrations,
    writeBackup,
} from "../../configuration/index.js";
import type { Migration, BackupOutcome } from "../../configuration/index.js";
import {
    maintainHistory,
    checkRefreshes,
    recordRefreshCheckRun,
    migrateRefreshRecords,
    refreshThreadConfig,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
} from "../../rotation/index.js";
import type { Maintenance } from "../ports.js";
import { runHourly } from "./hourly.js";
// Why a refresh of every thread config is requested, as its log line ends.
const PRE_UPGRADE_JOB = "a refresh scheduled before the upgrade";

/** The migrations, in the order they run: what each upgrade still has to do to stored state. */
function migrationsFor(context: Maintenance): readonly Migration[] {
    return [
        {
            id: "refresh-records-per-thread",
            run: async (): Promise<void> => {
                await migrateRefreshRecords(context.rotation);
            },
        },
        {
            id: "retire-config-page",
            run: async (): Promise<void> => {
                await retireConfigPage(context.configuration, context.now());
            },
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
    const { rotation, configuration, now } = context;
    const migrations = migrationsFor(context);
    return {
        // A new install records migrations without applying any wiki content.
        install: async (): Promise<void> => {
            await startRefreshCheck(rotation.refreshJobs);
            await recordEveryMigration(migrations, configuration, now());
        },
        // Ensure the hourly retry is scheduled before migrating refresh records or scheduling threads.
        upgrade: async (): Promise<void> => {
            await startRefreshCheck(rotation.refreshJobs);
            await runMigrations(migrations, configuration);
            await scheduleEveryThreadRefresh(rotation);
        },
        refresh: async (name: string | undefined): Promise<void> => {
            await (name === undefined
                ? requestEveryThreadRefresh(rotation, PRE_UPGRADE_JOB)
                : refreshThreadConfig(name, rotation));
        },
        backup: async (): Promise<void> => {
            await writeBackup(configuration, now());
        },
        hourly: async (): Promise<void> => {
            await runHourly({
                record: async (): Promise<void> => {
                    await recordRefreshCheckRun(rotation, now());
                },
                prune: async (): Promise<void> => {
                    await maintainHistory(rotation, now());
                },
                migrate: async (): Promise<"finished" | "failed"> => await runMigrations(migrations, configuration),
                refresh: async (): Promise<void> => {
                    await checkRefreshes(rotation);
                },
                backup: async (): Promise<BackupOutcome> => await catchUpBackup(configuration, now()),
                count: async (): Promise<void> => {
                    await checkRunningCount(configuration);
                },
                complete: async (): Promise<void> => {
                    await rotation.refreshCheckRuns.complete(now());
                },
            });
        },
    };
}
