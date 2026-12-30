import { describe, expect, it } from "vitest";
import { MOVE_ENTRY, OWN_TEXT_ENTRY, REPLACE_ENTRY, THREAD_ENTRY } from "../../../../tests/support/changeFixtures.js";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { Change } from "../../../changes/index.js";
import { writeBackupPage } from "../../codecs/backupFormat.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { catchUpBackup, listBackupRevisions, writeBackup } from "./backup.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-11-15T10:05:00Z");
const CONFIG: ThreadConfig = { name: "regular-mt", enabled: true, title: "Regular", maxComments: 500, body: "Body" };
const OTHER_CONFIG: ThreadConfig = { ...CONFIG, name: "wc-01" };

describe(writeBackup, (): void => {
    it(
        "writes the stored list with the latest change in its header and reason, then records it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({
                storedConfigs: [CONFIG],
                changes: [THREAD_ENTRY, OWN_TEXT_ENTRY],
            });

            await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("written");
            expect(fakes.backupPage.write).toHaveBeenCalledExactlyOnceWith(
                writeBackupPage([CONFIG], {
                    savedAt: NOW,
                    by: "a moderator",
                    what: "changed regular-mt (title, body)",
                }),
                "2026-11-15 10:05 UTC, a moderator: changed regular-mt (title, body)",
            );
            await expect(fakes.backupState.state.read()).resolves.toStrictEqual({
                fingerprint: fingerprint([CONFIG]),
                savedAt: NOW,
                failedAt: undefined,
            });
        },
    );

    it.for<readonly [string, Change | undefined, string]>([
        ["an import", REPLACE_ENTRY, "a moderator: imported thread configs"],
        [
            "a restore",
            { ...REPLACE_ENTRY, source: "restore", moderator: undefined },
            "Sticky Manager: restored the thread configs from the backup page",
        ],
        [
            "the config page's last revision",
            { ...REPLACE_ENTRY, source: "configPage", moderator: undefined },
            "Sticky Manager: applied stickymgr/config revision rev-7",
        ],
        ["the move", MOVE_ENTRY, "Sticky Manager: moved the thread configs from stickymgr/config"],
        ["a pause", { ...THREAD_ENTRY, action: "paused", fields: [] }, "a moderator: paused regular-mt"],
        [
            "a start again",
            { ...THREAD_ENTRY, action: "startedAgain", fields: [] },
            "a moderator: started regular-mt again",
        ],
        [
            "an ending Sticky Manager made",
            { ...THREAD_ENTRY, action: "ended", moderator: undefined, fields: [] },
            "Sticky Manager: ended regular-mt",
        ],
        ["no change kept", undefined, "Sticky Manager: saved the thread configs"],
    ])("describes %s in its reason", TEST_OPTIONS, async ([, change, reason]): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({
            storedConfigs: [CONFIG],
            changes: change === undefined ? [] : [change],
        });

        await writeBackup(fakes.ports, NOW);

        expect(fakes.backupPage.write.mock.lastCall?.[1]).toBe(`2026-11-15 10:05 UTC, ${reason}`);
    });

    it("skips a list the page already holds", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts({
            storedConfigs: [CONFIG],
            backupFingerprint: fingerprint([CONFIG]),
        });

        await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("current");
        expect(fakes.backupPage.write).not.toHaveBeenCalled();
    });

    it(
        "writes nothing for an absent list, so a fresh install keeps an old backup page",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const fakes = createFakeConfigurationPorts();

            await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("current");
            expect(fakes.backupPage.write).not.toHaveBeenCalled();
        },
    );

    it("writes nothing from an unreadable list, and says so", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const errorSpy = silenceConsole("error");
        const fakes = createFakeConfigurationPorts({ unreadableList: "the stored thread configs are not JSON" });

        await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("unreadable");
        expect(fakes.backupPage.write).not.toHaveBeenCalled();
        expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
            "Did not write the backup page: the stored thread configs cannot be read (the stored thread configs are not JSON).",
        );
    });

    it(
        "writes again when the list changed during its write, then releases the lock",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [CONFIG] });
            fakes.backupPage.write.mockImplementationOnce(async (): Promise<void> => {
                fakes.setStoredConfigs([CONFIG, OTHER_CONFIG]);
                await Promise.resolve();
            });

            await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("written");
            expect(fakes.backupPage.write).toHaveBeenCalledTimes(2);
            expect(fakes.backupState.unlock).toHaveBeenCalledExactlyOnceWith();
        },
    );

    it(
        "repairs an interrupted wiki write even after settings return to the last recorded list",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            silenceConsole("error");
            const fakes = createFakeConfigurationPorts({
                storedConfigs: [OTHER_CONFIG],
                backupFingerprint: fingerprint([CONFIG]),
            });
            fakes.backupState.recordWritten.mockRejectedValueOnce(new Error("lost acknowledgement"));

            await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("failed");
            await expect(fakes.backupPage.read()).resolves.toMatchObject({
                content: writeBackupPage([OTHER_CONFIG], {
                    savedAt: NOW,
                    by: "Sticky Manager",
                    what: "saved the thread configs",
                }),
            });

            fakes.setStoredConfigs([CONFIG]);

            await expect(catchUpBackup(fakes.ports, NOW)).resolves.toBe("written");
            await expect(fakes.backupPage.read()).resolves.toMatchObject({
                content: writeBackupPage([CONFIG], {
                    savedAt: NOW,
                    by: "Sticky Manager",
                    what: "saved the thread configs",
                }),
            });
        },
    );

    it("leaves the work to the write under way", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [CONFIG] });
        fakes.backupState.tryLock.mockResolvedValue(false);

        await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("busy");
        expect(fakes.backupPage.write).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledExactlyOnceWith("Left the backup page to the write already under way.");
    });

    it(
        "records a failed write, which the hourly check retries, and releases the lock",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const errorSpy = silenceConsole("error");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [CONFIG] });
            const unavailable = new Error("Reddit unavailable");
            fakes.backupPage.write.mockRejectedValue(unavailable);

            await expect(writeBackup(fakes.ports, NOW)).resolves.toBe("failed");
            await expect(fakes.backupState.state.read()).resolves.toMatchObject({ failedAt: NOW });
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                "Could not write the backup page; the hourly check retries it:",
                "unexpected failure",
            );
        },
    );
});

describe(catchUpBackup, (): void => {
    it(
        "alerts moderators once when the hourly write fails too, and lets the next failure alert again once one succeeds",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            silenceConsole("error");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [CONFIG] });
            fakes.backupPage.write.mockRejectedValueOnce(new Error("Reddit unavailable"));
            fakes.backupPage.write.mockRejectedValueOnce(new Error("Reddit unavailable"));

            await catchUpBackup(fakes.ports, NOW);
            await catchUpBackup(fakes.ports, new Date("2026-11-15T11:05:00Z"));
            await catchUpBackup(fakes.ports, new Date("2026-11-15T12:05:00Z"));

            expect(fakes.notifyModerators).toHaveBeenCalledExactlyOnceWith({
                subject: "Sticky Manager could not update its backup page",
                bodyMarkdown:
                    "Sticky Manager could not update its backup page, stickymgr/backup, since 2026-11-15 10:05 UTC. It retries every hour.\n\nThe thread configs themselves are saved, and every change is still recorded in the change history.",
            });
            expect(fakes.backupFailureAlert.release).toHaveBeenCalledExactlyOnceWith();
            await expect(fakes.backupState.state.read()).resolves.toMatchObject({ failedAt: undefined });
        },
    );
});

describe(listBackupRevisions, (): void => {
    it("lists the backup page's last 25 revisions", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts();

        await listBackupRevisions(fakes.ports);

        expect(fakes.backupPage.revisions).toHaveBeenCalledExactlyOnceWith(25);
    });
});
