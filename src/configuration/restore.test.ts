import { describe, expect, it } from "vitest";
import { backupRevisionId } from "../../tests/support/fakeBackup.js";
import { createFakeConfigurationPorts } from "../../tests/support/fakeConfigurationPorts.js";
import type { FakeConfigurationOptions } from "../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import { writeBackupPage } from "./domain/backupFormat.js";
import type { BackupHeader } from "./domain/backupFormat.js";
import type { ThreadConfig } from "./domain/threadConfig.js";
import { readThreadConfigsText } from "./domain/threadConfigsText.js";
import { restoreFromBackup } from "./restore.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const HEADER: BackupHeader = { savedAt: new Date("2026-11-14T10:02:00Z"), by: "u/mod_user", what: "added b" };
const THREAD_A: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };
const THREAD_B: ThreadConfig = { ...THREAD_A, name: "b", enabled: false };

/** Options for a backup page whose latest revision holds `content`. */
function backupHolding(content: string, author = "ukpol-sticky"): FakeConfigurationOptions {
    return { backupRevisions: [{ revisionId: backupRevisionId(9), content, reason: "a reason", author }] };
}

describe(restoreFromBackup, (): void => {
    it(
        "restores the backup page's thread configs when none are stored, through the change path",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const logSpy = silenceConsole("log");
            const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage([THREAD_A, THREAD_B], HEADER)));

            await expect(restoreFromBackup(fakes.ports)).resolves.toBe("restored");
            expect(fakes.storedConfigs()).toStrictEqual([THREAD_A, THREAD_B]);
            expect(fakes.changeHistory.add.mock.lastCall?.[0]).toMatchObject({
                kind: "replace",
                moderator: undefined,
                source: "restore",
                revisionId: backupRevisionId(9),
                added: ["a", "b"],
            });
            expect(logSpy).toHaveBeenCalledWith(
                `Restored 2 thread configs from backup page revision ${backupRevisionId(9)}, last written by u/ukpol-sticky.`,
            );
        },
    );

    it(
        "requests the running threads' refreshes, so each publishes a new live post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage([THREAD_A, THREAD_B], HEADER)));

            await restoreFromBackup(fakes.ports);

            expect(fakes.threadRefreshes.request).toHaveBeenCalledExactlyOnceWith(
                "a",
                "it was restored from the backup page",
            );
        },
    );

    it("leaves stored thread configs alone", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({
            ...backupHolding(writeBackupPage([THREAD_B], HEADER)),
            storedConfigs: [THREAD_A],
        });

        await expect(restoreFromBackup(fakes.ports)).resolves.toBe("stored");
        expect(fakes.storedConfigs()).toStrictEqual([THREAD_A]);
    });

    it("does nothing more when delivered twice", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage([THREAD_A], HEADER)));

        await restoreFromBackup(fakes.ports);

        await expect(restoreFromBackup(fakes.ports)).resolves.toBe("stored");
        expect(fakes.threadConfigStore.commit).toHaveBeenCalledExactlyOnceWith(
            [THREAD_A],
            fakes.changeHistory.add.mock.lastCall?.[0],
        );
    });

    it("starts empty without a backup page", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const logSpy = silenceConsole("log");

        await expect(restoreFromBackup(createFakeConfigurationPorts().ports)).resolves.toBe("none");
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "There is no backup page stickymgr/backup, so Sticky Manager starts with no thread configs.",
        );
    });

    it("starts empty from a backup page that holds no thread configs", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage([], HEADER)));

        await expect(restoreFromBackup(fakes.ports)).resolves.toBe("none");
        expect(fakes.threadConfigStore.commit).not.toHaveBeenCalled();
    });

    it("stores nothing, and alerts once, when the page fails the checks", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const errorSpy = silenceConsole("error");
        const fakes = createFakeConfigurationPorts(backupHolding("name: [unclosed", "mod_user"));
        const read = readThreadConfigsText("name: [unclosed");
        const problem =
            read.kind === "invalid" && read.problem.kind === "invalidYaml" ? read.problem.errors.join(" ") : "";

        await expect(restoreFromBackup(fakes.ports)).resolves.toBe("failed");

        await restoreFromBackup(fakes.ports);

        expect(fakes.storedConfigs()).toBeUndefined();
        expect(fakes.notifyModerators).toHaveBeenCalledExactlyOnceWith({
            subject: "Sticky Manager could not restore its thread configs",
            bodyMarkdown: [
                `The backup page stickymgr/backup could not be restored: ${problem}`,
                "Sticky Manager starts with no thread configs. In the subreddit's mod menu, open Sticky Manager threads and use Import to bring them in, from an earlier backup revision, say.",
            ].join("\n\n"),
        });
        expect(errorSpy).toHaveBeenCalledWith(
            `Could not restore backup page revision ${backupRevisionId(9)}, last written by u/mod_user: ${problem}`,
        );
    });

    it(
        "alerts the problems a restored list keeps, other than over ten running",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            silenceConsole("warn");
            const shared = [
                { ...THREAD_A, slot: 2 },
                { ...THREAD_B, slot: 2 },
            ];
            const fakes = createFakeConfigurationPorts(backupHolding(writeBackupPage(shared, HEADER)));

            await restoreFromBackup(fakes.ports);

            expect(fakes.notifyModerators).toHaveBeenCalledExactlyOnceWith({
                subject: "Sticky Manager's thread configs break rules it now checks",
                bodyMarkdown: [
                    "Sticky Manager stored these thread configs as they were, but they break rules it now checks:",
                    "* a and b both ask for slot 2; each pinned thread needs its own slot.",
                    "Fix them in the subreddit's mod menu: Sticky Manager threads. Until then, changes that do not involve them still save.",
                ].join("\n\n"),
            });
        },
    );
});
