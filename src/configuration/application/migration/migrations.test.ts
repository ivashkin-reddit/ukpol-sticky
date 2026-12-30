import { describe, expect, it, vi } from "vitest";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { recordEveryMigration, runMigrations } from "./migrations.js";
import type { Migration } from "./migrations.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** Migrations with these IDs, each passing its ID to `onRun` when it runs. */
function migrationsRecording(ids: readonly string[], onRun: (id: string) => void): readonly Migration[] {
    return ids.map((id: string): Migration => ({
        id,
        run: async (): Promise<void> => {
            onRun(id);
            await Promise.resolve();
        },
    }));
}

/** A list of what ran, and the callback that adds to it. */
function recordingRuns(): Readonly<{ ran: readonly string[]; onRun: (id: string) => void }> {
    const ran: string[] = [];
    return {
        ran,
        onRun: (id: string): void => {
            ran.push(id);
        },
    };
}

describe(runMigrations, (): void => {
    it("runs each pending migration once, in order, and records it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ appliedMigrations: ["first"] });
        const { ran, onRun } = recordingRuns();
        const migrations = migrationsRecording(["first", "second", "third"], onRun);

        await expect(runMigrations(migrations, fakes.ports)).resolves.toBe("finished");
        expect(ran).toStrictEqual(["second", "third"]);
        await expect(fakes.ports.migrationLog.applied()).resolves.toStrictEqual(new Set(["first", "second", "third"]));
    });

    it("runs nothing a second time", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts();
        const { ran, onRun } = recordingRuns();
        const migrations = migrationsRecording(["first", "second"], onRun);

        await runMigrations(migrations, fakes.ports);
        await runMigrations(migrations, fakes.ports);

        expect(ran).toStrictEqual(["first", "second"]);
    });

    it(
        "stops at a failure, alerts once, leaves the rest for the next run, and never throws",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            const errorSpy = silenceConsole("error");
            const fakes = createFakeConfigurationPorts();
            const unavailable = new Error("Reddit unavailable");
            const later = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
            const migrations: readonly Migration[] = [
                { id: "broken", run: vi.fn<() => Promise<void>>().mockRejectedValue(unavailable) },
                { id: "later", run: later },
            ];

            await expect(runMigrations(migrations, fakes.ports)).resolves.toBe("failed");

            await runMigrations(migrations, fakes.ports);

            expect(later).not.toHaveBeenCalled();
            expect(fakes.notifyModerators).toHaveBeenCalledExactlyOnceWith({
                subject: "Sticky Manager could not finish upgrading",
                bodyMarkdown: [
                    "Sticky Manager could not finish upgrading. It tries again every hour, and managed threads keep running meanwhile.",
                    "If this alert is not followed by a finished upgrade within a day, the developer has the details in the app's logs.",
                ].join("\n\n"),
            });
            expect(errorSpy).toHaveBeenCalledWith(
                "Migration broken failed; it runs again at the next hourly check:",
                "unexpected failure",
            );
        },
    );

    it("lets go of the failure alert's latch once every migration has run", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts();

        await runMigrations(migrationsRecording(["first"], recordingRuns().onRun), fakes.ports);

        expect(fakes.migrationFailureAlert.release).toHaveBeenCalledExactlyOnceWith();
    });
});

describe(recordEveryMigration, (): void => {
    it("records every migration as applied, running none", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts();
        const { ran, onRun } = recordingRuns();

        await recordEveryMigration(migrationsRecording(["first", "second"], onRun), fakes.ports, new Date());

        expect(ran).toStrictEqual([]);
        await expect(fakes.ports.migrationLog.applied()).resolves.toStrictEqual(new Set(["first", "second"]));
    });
});
