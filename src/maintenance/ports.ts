import type { Migration, BackupOutcome } from "../configuration/index.js";

export interface HourlyChecks {
    readonly record: () => Promise<void>;
    readonly prune: () => Promise<void>;
    readonly migrate: () => Promise<"finished" | "failed">;
    readonly refresh: () => Promise<void>;
    readonly backup: () => Promise<BackupOutcome>;
    readonly count: () => Promise<void>;
    readonly complete: () => Promise<void>;
}

export interface Maintenance {
    /** One upgrade per installation. A successful claim returns its release. */
    readonly claimUpgrade: () => Promise<(() => Promise<void>) | undefined>;
    readonly installCheck: () => Promise<void>;
    readonly recordMigrations: (steps: readonly Migration[]) => Promise<void>;
    readonly runMigrations: (steps: readonly Migration[]) => Promise<"failed" | "finished">;
    readonly migrateRecords: () => Promise<void>;
    readonly retirePage: () => Promise<void>;
    readonly scheduleAll: () => Promise<void>;
    readonly requestAll: (reason: string) => Promise<void>;
    readonly refresh: (name: string) => Promise<void>;
    readonly writeBackup: () => Promise<void>;
    readonly checks: Omit<HourlyChecks, "migrate">;
}
