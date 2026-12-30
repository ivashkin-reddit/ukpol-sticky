import {
    catchUpBackup,
    checkRunningCount,
    recordEveryMigration,
    retireConfigPage,
    runMigrations,
    writeBackup,
} from "../configuration/index.js";
import type { ConfigurationPorts, Migration, BackupOutcome } from "../configuration/index.js";
import { createJobs } from "../maintenance/index.js";
import type { Jobs, Maintenance } from "../maintenance/index.js";
import {
    maintainHistory,
    cleanDeleted,
    rotateIfCapReached,
    checkRefreshes,
    recordRefreshCheckRun,
    migrateRefreshRecords,
    refreshThreadConfig,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
} from "../rotation/index.js";
import type { RotationPorts, NewComment } from "../rotation/index.js";
import type { RotationContext } from "./contexts.js";
import { rotationPorts, configurationPorts, upgradeLock } from "./ports.js";

function hourlyOperations(rotation: RotationPorts, configuration: ConfigurationPorts): Maintenance["checks"] {
    return {
        record: async (): Promise<void> => {
            await recordRefreshCheckRun(rotation, new Date());
        },
        prune: async (): Promise<void> => {
            await maintainHistory(rotation, new Date());
        },
        refresh: async (): Promise<void> => {
            await checkRefreshes(rotation);
        },
        backup: async (): Promise<BackupOutcome> => await catchUpBackup(configuration, new Date()),
        count: async (): Promise<void> => {
            await checkRunningCount(configuration);
        },
        complete: async (): Promise<void> => {
            await rotation.refreshCheckRuns.complete(new Date());
        },
    };
}

function operations(context: RotationContext): Maintenance {
    const rotation = rotationPorts(context);
    const configuration = configurationPorts(context, rotation);
    return {
        claimUpgrade: upgradeLock(context),
        installCheck: async (): Promise<void> => {
            await startRefreshCheck(rotation.refreshJobs);
        },
        recordMigrations: async (steps: readonly Migration[]): Promise<void> => {
            await recordEveryMigration(steps, configuration, new Date());
        },
        runMigrations: async (steps: readonly Migration[]): Promise<"failed" | "finished"> =>
            await runMigrations(steps, configuration),
        migrateRecords: async (): Promise<void> => {
            await migrateRefreshRecords(rotation);
        },
        retirePage: async (): Promise<void> => {
            await retireConfigPage(configuration, new Date());
        },
        scheduleAll: async (): Promise<void> => {
            await scheduleEveryThreadRefresh(rotation);
        },
        requestAll: async (reason: string): Promise<void> => {
            await requestEveryThreadRefresh(rotation, reason);
        },
        refresh: async (name: string): Promise<void> => {
            await refreshThreadConfig(name, rotation);
        },
        writeBackup: async (): Promise<void> => {
            await writeBackup(configuration, new Date());
        },
        checks: hourlyOperations(rotation, configuration),
    };
}
export function bindJobs(context: RotationContext): Jobs {
    return createJobs(operations(context));
}
interface Events {
    readonly comment: (comment: NewComment) => Promise<void>;
    readonly deleted: (id: string) => Promise<void>;
}
export function bindEvents(context: RotationContext): Events {
    const rotation = rotationPorts(context);
    return {
        comment: async (comment: NewComment): Promise<void> => {
            await rotateIfCapReached(comment, rotation);
        },
        deleted: async (id: string): Promise<void> => {
            await cleanDeleted(id, rotation);
        },
    };
}
