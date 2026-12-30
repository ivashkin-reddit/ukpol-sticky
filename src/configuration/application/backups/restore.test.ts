import { describe, expect, it } from "vitest";
import { backupRevisionId } from "../../../../tests/support/fakeBackup.js";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import type { FakeConfigurationOptions } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { writeBackupPage } from "../../codecs/backupFormat.js";
import type { BackupHeader } from "../../codecs/backupFormat.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { inspectRecovery } from "./restore.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const HEADER: BackupHeader = { savedAt: new Date("2026-11-14T10:02:00Z"), by: "u/mod_user", what: "added b" };
const THREAD_A: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };
const THREAD_B: ThreadConfig = { ...THREAD_A, name: "b", enabled: false };

/** Options for a backup page whose latest revision holds `content`. */
function backupHolding(content: string, author = "ukpol-sticky"): FakeConfigurationOptions {
    return { backupRevisions: [{ revisionId: backupRevisionId(9), content, reason: "a reason", author }] };
}

describe(inspectRecovery, (): void => {
    it("leaves eleven running definitions on the wiki for review", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        silenceConsole("warn");
        const configs = Array.from({ length: 11 }, (_unused, index): ThreadConfig => ({
            ...THREAD_A,
            name: `trial-${String(index)}`,
        }));
        const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage(configs, HEADER)));

        await inspectRecovery(fakes.ports);
        await inspectRecovery(fakes.ports);

        expect([
            fakes.threadConfigStore.commit.mock.calls.length,
            fakes.threadRefreshes.request.mock.calls.length,
        ]).toStrictEqual([0, 0]);
    });

    it("offers review without starting any threads", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage([THREAD_A, THREAD_B], HEADER)));

        await expect(inspectRecovery(fakes.ports)).resolves.toMatchObject({
            kind: "review",
            revisionId: backupRevisionId(9),
        });
        expect(fakes.storedConfigs()).toBeUndefined();
    });

    it("leaves stored thread configs alone", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts({
            ...backupHolding(writeBackupPage([THREAD_A], HEADER)),
            storedConfigs: [],
        });

        await expect(inspectRecovery(fakes.ports)).resolves.toStrictEqual({ kind: "stored" });
        expect(fakes.backupPage.read).not.toHaveBeenCalled();
    });

    it("distinguishes absence from a foreign page and a failed read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("warn");
        const fakes = createFakeConfigurationPorts(backupHolding("another app"));

        await expect(inspectRecovery(createFakeConfigurationPorts().ports)).resolves.toStrictEqual({ kind: "new" });
        await expect(inspectRecovery(fakes.ports)).resolves.toStrictEqual({ kind: "unrecognised" });

        fakes.backupPage.read.mockRejectedValueOnce(new Error("offline"));

        await expect(inspectRecovery(fakes.ports)).resolves.toStrictEqual({ kind: "unavailable" });
    });
});
