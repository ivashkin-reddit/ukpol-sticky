import { describe, expect, it, vi } from "vitest";
import { freezeTime } from "../tests/support/fakeClock.js";
import { createFakeConfigurationPorts } from "../tests/support/fakeConfigurationPorts.js";
import { createFakeDevvitContext } from "../tests/support/fakeDevvitContext.js";
import type { FakeDevvitContext } from "../tests/support/fakeDevvitContext.js";
import { createFakeRotationPorts } from "../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../tests/support/silenceConsole.js";
import { configurationPorts, rotationPorts } from "./composition.js";
import type * as Composition from "./composition.js";
import {
    catchUpBackup,
    checkRunningCount,
    recordEveryMigration,
    restoreFromBackup,
    retireConfigPage,
    runMigrations,
} from "./configuration/index.js";
import type * as Configuration from "./configuration/index.js";
import type { ConfigurationPorts, Migration } from "./configuration/index.js";
import {
    checkRefreshes,
    migrateRefreshRecords,
    seedPinsPlaced,
    recordRefreshCheckRun,
    refreshThreadConfig,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
} from "./rotation/index.js";
import type * as Rotation from "./rotation/index.js";
import { onAppInstall, onAppUpgrade, onRefreshCheck, onRefreshJob } from "./triggers.js";

// The triggers and jobs that keep refreshes going: install, upgrade, each refresh job and the hourly check.

vi.mock(import("./composition.js"), (): Partial<typeof Composition> => ({
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

vi.mock(import("./configuration/index.js"), (): Partial<typeof Configuration> => ({
    catchUpBackup: vi.fn<typeof catchUpBackup>(),
    checkRunningCount: vi.fn<typeof checkRunningCount>(),
    recordEveryMigration: vi.fn<typeof recordEveryMigration>(),
    restoreFromBackup: vi.fn<typeof restoreFromBackup>(),
    retireConfigPage: vi.fn<typeof retireConfigPage>(),
    runMigrations: vi.fn<typeof runMigrations>(),
}));

vi.mock(import("./rotation/index.js"), (): Partial<typeof Rotation> => ({
    checkRefreshes: vi.fn<typeof checkRefreshes>(),
    migrateRefreshRecords: vi.fn<typeof migrateRefreshRecords>(),
    seedPinsPlaced: vi.fn<typeof seedPinsPlaced>(),
    recordRefreshCheckRun: vi.fn<typeof recordRefreshCheckRun>(),
    refreshThreadConfig: vi.fn<typeof refreshThreadConfig>(),
    requestEveryThreadRefresh: vi.fn<typeof requestEveryThreadRefresh>(),
    scheduleEveryThreadRefresh: vi.fn<typeof scheduleEveryThreadRefresh>(),
    startRefreshCheck: vi.fn<typeof startRefreshCheck>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

interface Wiring {
    readonly devvit: FakeDevvitContext;
    readonly configuration: ConfigurationPorts;
    readonly rotation: FakeRotationPorts;
}

/** A Devvit context, with the composition root building fake ports from it. */
function wired(): Wiring {
    const devvit = createFakeDevvitContext();
    const configuration = createFakeConfigurationPorts().ports;
    const rotation = createFakeRotationPorts();
    vi.mocked(configurationPorts).mockReturnValue(configuration);
    vi.mocked(rotationPorts).mockReturnValue(rotation.ports);
    return { devvit, configuration, rotation };
}

/** The migrations given, by ID. */
function migrationIds(migrations: readonly Migration[] | undefined): readonly string[] {
    return (migrations ?? []).map((migration: Migration): string => migration.id);
}

describe("install and upgrade", (): void => {
    it(
        "starts the refresh check, records every migration, then restores from the backup page, on install",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { devvit, configuration, rotation } = wired();
            await onAppInstall({}, devvit.context);

            expect(vi.mocked(startRefreshCheck)).toHaveBeenCalledExactlyOnceWith(rotation.ports.refreshJobs);
            expect(migrationIds(vi.mocked(recordEveryMigration).mock.lastCall?.[0])).toStrictEqual([
                "refresh-records-per-thread",
                "retire-config-page",
                "pins-placed",
            ]);
            expect(vi.mocked(restoreFromBackup)).toHaveBeenCalledExactlyOnceWith(configuration);
            expect(vi.mocked(startRefreshCheck)).toHaveBeenCalledBefore(vi.mocked(recordEveryMigration));
            // Recorded first: a failed restore must never leave the retirement to run on a new installation.
            expect(vi.mocked(recordEveryMigration)).toHaveBeenCalledBefore(vi.mocked(restoreFromBackup));
        },
    );

    it(
        "starts the refresh check, runs the migrations in order, then schedules each thread config's next refresh, on upgrade",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { devvit, configuration, rotation } = wired();
            await onAppUpgrade({}, devvit.context);

            expect(vi.mocked(startRefreshCheck)).toHaveBeenCalledExactlyOnceWith(rotation.ports.refreshJobs);
            expect(vi.mocked(runMigrations).mock.lastCall?.[1]).toBe(configuration);
            expect(migrationIds(vi.mocked(runMigrations).mock.lastCall?.[0])).toStrictEqual([
                "refresh-records-per-thread",
                "retire-config-page",
                "pins-placed",
            ]);
            expect(vi.mocked(scheduleEveryThreadRefresh)).toHaveBeenCalledExactlyOnceWith(rotation.ports);
            // Migrated first, or every thread config would read as unapplied and be refreshed at once.
            expect(vi.mocked(runMigrations)).toHaveBeenCalledBefore(vi.mocked(scheduleEveryThreadRefresh));
        },
    );

    it("runs each migration's own use case", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { devvit, configuration, rotation } = wired();
        await onAppUpgrade({}, devvit.context);
        const migrations = vi.mocked(runMigrations).mock.lastCall?.[0] ?? [];

        await Promise.all(
            migrations.map(async (migration: Migration): Promise<void> => {
                await migration.run();
            }),
        );

        expect(vi.mocked(migrateRefreshRecords)).toHaveBeenCalledExactlyOnceWith(rotation.ports);
        expect(vi.mocked(retireConfigPage).mock.lastCall?.[0]).toBe(configuration);
        expect(vi.mocked(seedPinsPlaced)).toHaveBeenCalledExactlyOnceWith(rotation.ports);
    });
});

describe("refresh jobs and the refresh check", (): void => {
    it("refreshes the thread config a refresh job names", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { devvit, rotation } = wired();
        await onRefreshJob({ configName: "daily-thread" }, devvit.context);

        expect(vi.mocked(refreshThreadConfig)).toHaveBeenCalledExactlyOnceWith("daily-thread", rotation.ports);
    });

    it(
        "requests a refresh of every thread config for a refresh job from before the upgrade",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { devvit, rotation } = wired();
            await onRefreshJob({}, devvit.context);

            expect(vi.mocked(requestEveryThreadRefresh)).toHaveBeenCalledExactlyOnceWith(
                rotation.ports,
                "a refresh scheduled before the upgrade",
            );
            expect(vi.mocked(refreshThreadConfig)).not.toHaveBeenCalled();
        },
    );

    it("records its run first, at the time it runs", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime("2026-12-07T15:43:13Z");
        const { devvit, rotation } = wired();
        await onRefreshCheck({}, devvit.context);

        expect(vi.mocked(recordRefreshCheckRun)).toHaveBeenCalledExactlyOnceWith(
            rotation.ports,
            new Date("2026-12-07T15:43:13Z"),
        );
        // Recorded first: stored state shows the run however its other steps go.
        expect(vi.mocked(recordRefreshCheckRun)).toHaveBeenCalledBefore(vi.mocked(runMigrations));
    });

    it(
        "finishes the upgrade, checks the refreshes, catches up the backup page and checks the running count, in order",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { devvit, configuration, rotation } = wired();
            await onRefreshCheck({}, devvit.context);

            expect(vi.mocked(checkRefreshes)).toHaveBeenCalledExactlyOnceWith(rotation.ports);
            expect(vi.mocked(catchUpBackup).mock.lastCall?.[0]).toBe(configuration);
            expect(vi.mocked(checkRunningCount)).toHaveBeenCalledExactlyOnceWith(configuration);
            expect(vi.mocked(runMigrations)).toHaveBeenCalledBefore(vi.mocked(checkRefreshes));
            expect(vi.mocked(catchUpBackup)).toHaveBeenCalledBefore(vi.mocked(checkRunningCount));
        },
    );

    it(
        "runs every step of the refresh check when one fails, then fails, logging which",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            freezeTime("2026-11-20T03:00:00Z");
            const errorSpy = silenceConsole("error");
            const { devvit, configuration } = wired();
            const unavailable = new Error("scheduler unavailable");
            vi.mocked(checkRefreshes).mockRejectedValue(unavailable);

            await expect(onRefreshCheck({}, devvit.context)).rejects.toThrow(
                new AggregateError([unavailable], "The refresh check failed in 1 of its steps."),
            );
            expect(vi.mocked(catchUpBackup)).toHaveBeenCalledExactlyOnceWith(
                configuration,
                new Date("2026-11-20T03:00:00Z"),
            );
            expect(vi.mocked(checkRunningCount)).toHaveBeenCalledExactlyOnceWith(configuration);
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                "The refresh check could not check the refreshes:",
                unavailable,
            );
        },
    );
});
