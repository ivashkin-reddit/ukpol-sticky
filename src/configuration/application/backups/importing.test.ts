import { describe, expect, it } from "vitest";
import { backupRevisionId } from "../../../../tests/support/fakeBackup.js";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { writesMade } from "../../../../tests/support/writes.js";
import { writeBackupPage } from "../../codecs/backupFormat.js";
import type { BackupHeader } from "../../codecs/backupFormat.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { describeImport } from "./importing.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const HEADER: BackupHeader = { savedAt: new Date("2026-11-15T10:02:00Z"), by: "u/mod_user", what: "added c" };
const THREAD_A: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };
const THREAD_B: ThreadConfig = { ...THREAD_A, name: "b" };
const THREAD_C: ThreadConfig = { ...THREAD_A, name: "c" };

describe(describeImport, (): void => {
    it(
        "distinguishes a pasted setup marker from an intentionally empty backup",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
            const setup = "  # Sticky Manager's backup of its thread configs.\r\n";
            const empty = writeBackupPage([], HEADER);

            await expect(describeImport({ kind: "paste", text: setup }, fakes.ports)).resolves.toStrictEqual({
                kind: "setupRevision",
            });
            await expect(describeImport({ kind: "paste", text: empty }, fakes.ports)).resolves.toMatchObject({
                kind: "summary",
                configs: [],
                diff: { deleted: ["a"] },
            });
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );

    it("refuses an empty backup when stored settings cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({ unreadableList: "not JSON" });
        const text = writeBackupPage([], HEADER);

        await expect(describeImport({ kind: "paste", text }, fakes.ports)).resolves.toStrictEqual({
            kind: "emptyRecovery",
        });
    });

    it(
        "rejects a scalar document in both a pasted list and a backup revision",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const content = `${writeBackupPage([THREAD_A], HEADER)}---\nfalse`;
            const revisionId = backupRevisionId(1);
            const fakes = createFakeConfigurationPorts({
                storedConfigs: [THREAD_A, THREAD_B],
                backupRevisions: [{ revisionId, content, reason: "Incomplete revision" }],
            });
            const invalid = { kind: "unreadableText", problem: { kind: "invalidSchema" } };

            await expect(describeImport({ kind: "paste", text: content }, fakes.ports)).resolves.toMatchObject(invalid);
            await expect(describeImport({ kind: "revision", revisionId }, fakes.ports)).resolves.toMatchObject(invalid);
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );

    it("summarises a paste against the stored list, changing nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A, THREAD_B] });
        const pausedA: ThreadConfig = { ...THREAD_A, enabled: false, title: "New A", maxComments: 6 };
        const text = writeBackupPage([pausedA, THREAD_C], HEADER);

        await expect(describeImport({ kind: "paste", text }, fakes.ports)).resolves.toStrictEqual({
            kind: "summary",
            configs: [pausedA, THREAD_C],
            diff: { added: ["c"], changed: ["a"], deleted: ["b"], paused: ["a"], resumed: [] },
            changedFields: [{ configName: "a", fields: ["title", "maxComments"] }],
            problems: [],
            listFingerprint: fakes.listFingerprint(),
            textFingerprint: fingerprint(text),
            matchesStored: false,
            replacesUnreadable: false,
        });
        expect(writesMade(fakes.writes)).toStrictEqual([]);
    });

    it("finds no change in a thread written another way that means the same", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({ storedConfigs: [{ ...THREAD_A, slot: 2, sticky: true }] });
        const text = writeBackupPage([{ ...THREAD_A, slot: 2, lockOnRefresh: false }], HEADER);

        await expect(describeImport({ kind: "paste", text }, fakes.ports)).resolves.toMatchObject({
            diff: { added: [], changed: [], deleted: [], paused: [], resumed: [] },
            changedFields: [],
        });
    });

    it("refuses a paste over 500,000 characters before parsing it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts();

        await expect(describeImport({ kind: "paste", text: "x".repeat(500_001) }, fakes.ports)).resolves.toStrictEqual({
            kind: "tooLong",
            length: 500_001,
        });
        expect(fakes.threadConfigStore.read).not.toHaveBeenCalled();
    });

    it(
        "preserves numbered and weekday monthly rules through backup and import",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const configs: ThreadConfig[] = [
                { ...THREAD_A, frequency: "monthly", monthly: "31", postTime: "08:00" },
                { ...THREAD_B, frequency: "monthly", monthly: "last-sunday", postTime: "18:00" },
            ];
            const source = { kind: "paste", text: writeBackupPage(configs, HEADER) } as const;

            await expect(describeImport(source, createFakeConfigurationPorts().ports)).resolves.toMatchObject({
                configs,
                problems: [],
            });
        },
    );

    it("identifies which of the resumed entries were previously ended", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({
            storedConfigs: [
                { ...THREAD_A, enabled: false, ended: true },
                { ...THREAD_B, enabled: false },
            ],
        });
        const text = writeBackupPage([THREAD_A, THREAD_B], HEADER);

        await expect(describeImport({ kind: "paste", text }, fakes.ports)).resolves.toMatchObject({
            diff: { resumed: ["a", "b"] },
            changedFields: [{ configName: "a", restart: true }],
        });
    });

    it("reads a revision the backup page lists", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const content = writeBackupPage([THREAD_A], HEADER);
        const fakes = createFakeConfigurationPorts({
            backupRevisions: [
                { revisionId: backupRevisionId(1), content, reason: "2026-11-15 10:02 UTC, u/mod_user: added a" },
            ],
        });

        await expect(
            describeImport({ kind: "revision", revisionId: backupRevisionId(1) }, fakes.ports),
        ).resolves.toMatchObject({
            kind: "summary",
            configs: [THREAD_A],
            textFingerprint: fingerprint(content),
        });
    });

    it("reads only a revision the backup page lists", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts({
            backupRevisions: [{ revisionId: backupRevisionId(1), content: "", reason: "…" }],
        });

        await expect(
            describeImport({ kind: "revision", revisionId: backupRevisionId(2) }, fakes.ports),
        ).resolves.toStrictEqual({
            kind: "unknownRevision",
        });
        expect(fakes.backupPage.read).not.toHaveBeenCalled();
    });

    it("reports text that cannot be read as thread configs", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts();

        await expect(describeImport({ kind: "paste", text: "name: [unclosed" }, fakes.ports)).resolves.toMatchObject({
            kind: "unreadableText",
            problem: { kind: "invalidYaml" },
        });
    });

    it("lists the problems that would refuse it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts();
        const eleven = Array.from({ length: 11 }, (_unused: unknown, index: number): ThreadConfig => ({
            ...THREAD_A,
            name: `t${String(index)}`,
        }));

        const summary = await describeImport({ kind: "paste", text: writeBackupPage(eleven, HEADER) }, fakes.ports);

        expect(summary.kind === "summary" ? summary.problems : undefined).toStrictEqual([
            { kind: "tooManyRunning", count: 11 },
        ]);
    });

    it("says when it would replace a stored list that cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({ unreadableList: "not JSON" });

        await expect(
            describeImport({ kind: "paste", text: writeBackupPage([THREAD_A], HEADER) }, fakes.ports),
        ).resolves.toMatchObject({
            kind: "summary",
            diff: { added: ["a"], changed: [], deleted: [], paused: [], resumed: [] },
            replacesUnreadable: true,
        });
    });
});
