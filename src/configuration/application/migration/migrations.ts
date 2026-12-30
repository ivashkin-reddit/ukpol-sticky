import { failureKind } from "../../../diagnostics/index.js";
import { alertOnce } from "../../../notifications/index.js";
import type { ConfigurationPorts } from "../../ports.js";

// Upgrades that change stored state run once each, in order, from onAppUpgrade and, after a failure, the hourly check.
// Every migration is safe to repeat: one interrupted part-way finishes on its next run.

export interface Migration {
    readonly id: string;
    readonly run: () => Promise<void>;
}

export type MigrationPorts = Pick<ConfigurationPorts, "migrationFailureAlert" | "migrationLog" | "notifyModerators">;

/** Alerts moderators, once until the migrations finish, that the upgrade is unfinished. */
async function alertUnfinished(ports: MigrationPorts): Promise<void> {
    await alertOnce(
        { latch: ports.migrationFailureAlert, notifyModerators: ports.notifyModerators },
        {
            subject: "Sticky Manager could not finish upgrading",
            bodyMarkdown: [
                "Sticky Manager could not finish upgrading. It tries again every hour, and managed threads keep running meanwhile.",
                "If this alert is not followed by a finished upgrade within a day, the developer has the details in the app's logs.",
            ].join("\n\n"),
        },
        "that the upgrade is unfinished",
    );
}

/** Runs one migration and records it; false, logged and alerted, when it fails. */
async function runOne(migration: Migration, ports: MigrationPorts): Promise<boolean> {
    console.log(`Running migration ${migration.id}.`);
    try {
        await migration.run();
    } catch (error: unknown) {
        console.error(`Migration ${migration.id} failed; it runs again at the next hourly check:`, failureKind(error));
        await alertUnfinished(ports);
        return false;
    }

    await ports.migrationLog.record(migration.id, new Date());
    console.log(`Migration ${migration.id} finished.`);
    return true;
}

/** Runs `pending` in order, recording each as it finishes; stops at the first failure. */
async function runInOrder(pending: readonly Migration[], ports: MigrationPorts): Promise<"failed" | "finished"> {
    const [next, ...rest] = pending;
    if (next === undefined) {
        return "finished";
    }

    return (await runOne(next, ports)) ? await runInOrder(rest, ports) : "failed";
}

/**
 * Runs every migration not yet recorded, in order, stopping at a failure, which alerts moderators once. A migration's
 * failure is logged and alerted, not thrown: the hourly check runs what is left.
 */
export async function runMigrations(
    migrations: readonly Migration[],
    ports: MigrationPorts,
): Promise<"failed" | "finished"> {
    const applied = await ports.migrationLog.applied();
    const outcome = await runInOrder(
        migrations.filter((migration: Migration): boolean => !applied.has(migration.id)),
        ports,
    );
    if (outcome === "finished") {
        await ports.migrationFailureAlert.release();
    }

    return outcome;
}

/** At install: a new installation has nothing to migrate, so every migration is recorded as applied. */
export async function recordEveryMigration(
    migrations: readonly Migration[],
    ports: Pick<ConfigurationPorts, "migrationLog">,
    now: Date,
): Promise<void> {
    await Promise.all(
        migrations.map(async (migration: Migration): Promise<void> => {
            await ports.migrationLog.record(migration.id, now);
        }),
    );
}
