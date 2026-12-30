import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { Change } from "../../../changes/index.js";
import type { ModeratorAlert } from "../../../notifications/ports.js";
import { backupReason, writeBackupPage } from "../../codecs/backupFormat.js";
import type { BackupHeader } from "../../codecs/backupFormat.js";
import { readThreadConfigsText } from "../../codecs/threadConfigsText.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { summarizeProblem } from "../configProblemWording.js";
import { configPageNotice, retireConfigPage } from "./retirement.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-11-20T03:00:00Z");
const HEADER: BackupHeader = { savedAt: NOW, by: "u/mod_user", what: "a header the page ignores" };
const THREAD_A: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };
const THREAD_B: ThreadConfig = { ...THREAD_A, name: "b" };
const NOTICE_REASON = "Sticky Manager 2.0.0 moved the thread configs to its mod menu; see stickymgr/backup";

function kindsOf(calls: readonly (readonly [Change])[]): readonly string[] {
    return calls.map(([change]: readonly [Change]): string => change.kind);
}

describe(retireConfigPage, (): void => {
    it(
        "applies a revision nothing applied, marks the page retired once, backs up and writes the notice",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            freezeTime("2026-11-20T03:00:00Z");
            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({
                storedConfigs: [THREAD_A],
                pageContent: writeBackupPage([THREAD_A, THREAD_B], HEADER),
                pageRevisionId: "rev-5",
                pageAuthor: "mod_user",
                acceptedRevision: "rev-4",
            });
            const backupHeader = { savedAt: NOW, by: "a moderator", what: "applied stickymgr/config revision rev-5" };

            await retireConfigPage(fakes.ports, NOW);
            await retireConfigPage(fakes.ports, NOW);

            expect(fakes.storedConfigs()).toStrictEqual([THREAD_A, THREAD_B]);
            expect(kindsOf(fakes.changeHistory.add.mock.calls)).toStrictEqual(["replace", "move"]);
            expect(fakes.backupPage.write).toHaveBeenCalledExactlyOnceWith(
                writeBackupPage([THREAD_A, THREAD_B], backupHeader),
                backupReason(backupHeader),
            );
            expect(fakes.page.writeNotice).toHaveBeenCalledExactlyOnceWith(configPageNotice(NOW), NOTICE_REASON);
            await expect(fakes.ports.retirement.read()).resolves.toStrictEqual({
                at: NOW,
                revisionId: "rev-5",
                noticeWritten: true,
                problemsAlerted: true,
            });
        },
    );

    it("rechecks for a Web save after losing the wiki transaction", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        silenceConsole("log");
        silenceConsole("warn");
        const fakes = createFakeConfigurationPorts({
            storedConfigs: [THREAD_A],
            pageContent: writeBackupPage([THREAD_B], HEADER),
            pageRevisionId: "rev-5",
        });
        const paused = [{ ...THREAD_A, enabled: false }];
        fakes.threadConfigStore.commit.mockImplementationOnce(async (): Promise<"conflict"> => {
            fakes.setStoredConfigs(paused);
            return await Promise.resolve("conflict");
        });

        await retireConfigPage(fakes.ports, NOW);
        await retireConfigPage(fakes.ports, NOW);

        expect(fakes.storedConfigs()).toStrictEqual(paused);
        expect(kindsOf(fakes.changeHistory.add.mock.calls)).toStrictEqual(["move"]);
        expect(fakes.store.writeAcceptedRevision).not.toHaveBeenCalled();
        expect(fakes.store.writeRejectedRevision).toHaveBeenCalledExactlyOnceWith("rev-5");
        expect(fakes.notifyModerators.mock.calls[0]?.[0].bodyMarkdown).toContain("newer settings");
    });

    it("records the revision's author as the moderator who applied it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({
            storedConfigs: [THREAD_A],
            pageContent: writeBackupPage([THREAD_B], HEADER),
            pageRevisionId: "rev-5",
            pageAuthor: "mod_user",
        });

        await retireConfigPage(fakes.ports, NOW);

        expect(fakes.changeHistory.add.mock.calls[0]?.[0]).toMatchObject({
            kind: "replace",
            moderator: "mod_user",
            source: "configPage",
            revisionId: "rev-5",
            added: ["b"],
            deleted: ["a"],
        });
    });

    it("leaves a revision already applied, and the stored list with it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({
            storedConfigs: [THREAD_A],
            pageContent: writeBackupPage([THREAD_B], HEADER),
            pageRevisionId: "rev-5",
            acceptedRevision: "rev-5",
        });

        await retireConfigPage(fakes.ports, NOW);

        expect(fakes.storedConfigs()).toStrictEqual([THREAD_A]);
        expect(kindsOf(fakes.changeHistory.add.mock.calls)).toStrictEqual(["move"]);
    });

    it(
        "alerts the author of a revision that fails the checks, and keeps the stored list",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const warnSpy = silenceConsole("warn");
            const fakes = createFakeConfigurationPorts({
                storedConfigs: [THREAD_A],
                pageContent: "name: [unclosed",
                pageRevisionId: "rev-5",
                pageAuthor: "mod_user",
            });

            const read = readThreadConfigsText("name: [unclosed");
            const problem = read.kind === "invalid" ? summarizeProblem(read.problem) : "";

            await retireConfigPage(fakes.ports, NOW);

            expect(fakes.storedConfigs()).toStrictEqual([THREAD_A]);
            expect(fakes.notifyModerators.mock.calls[0]?.[0]).toStrictEqual({
                subject: "Your last edit to stickymgr/config was not applied",
                bodyMarkdown: `/u/mod_user, Sticky Manager now manages threads from the subreddit's mod menu, and your last edit to stickymgr/config (revision rev-5) was not applied: ${problem}. Make the change in Sticky Manager threads.`,
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                `Did not apply config page revision rev-5 at the move: ${problem}.`,
            );
        },
    );

    it("never reads its own notice as thread configs", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({
            storedConfigs: [THREAD_A],
            pageContent: configPageNotice(NOW),
            pageRevisionId: "rev-9",
        });

        await retireConfigPage(fakes.ports, NOW);

        expect(fakes.storedConfigs()).toStrictEqual([THREAD_A]);
        expect(fakes.page.writeNotice).not.toHaveBeenCalled();
    });

    it(
        "tells the author of an edit made after the move that it was not applied",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({
                storedConfigs: [THREAD_A],
                retiredMarker: { at: NOW, revisionId: "rev-5", noticeWritten: false, problemsAlerted: true },
                pageContent: "name: changed",
                pageRevisionId: "rev-6",
                pageAuthor: "late_mod",
            });

            await retireConfigPage(fakes.ports, NOW);

            expect(fakes.notifyModerators).toHaveBeenCalledExactlyOnceWith({
                subject: "An edit to stickymgr/config was not applied",
                bodyMarkdown:
                    "/u/late_mod, your edit to stickymgr/config (revision rev-6) came after Sticky Manager moved its thread configs to the subreddit's mod menu, so it was not applied; it is in the page's history. Make the change in Sticky Manager threads.",
            });
            expect(fakes.page.writeNotice).toHaveBeenCalledExactlyOnceWith(configPageNotice(NOW), NOTICE_REASON);
        },
    );

    it("writes no notice where there is no config page", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A], configPageAbsent: true });

        await retireConfigPage(fakes.ports, NOW);

        expect(fakes.page.writeNotice).not.toHaveBeenCalled();
        await expect(fakes.ports.retirement.read()).resolves.toMatchObject({
            revisionId: undefined,
            noticeWritten: true,
        });
    });

    it("alerts over ten running and the other problems once", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        silenceConsole("warn");
        const twelve = Array.from({ length: 12 }, (_unused: unknown, index: number): ThreadConfig => ({
            ...THREAD_A,
            name: `t${String(index)}`,
            ...(index < 2 ? { slot: 1 } : {}),
        }));
        const fakes = createFakeConfigurationPorts({ storedConfigs: twelve, acceptedRevision: "rev-2" });

        await retireConfigPage(fakes.ports, NOW);
        await retireConfigPage(fakes.ports, NOW);

        expect(
            fakes.notifyModerators.mock.calls.map(([alert]: readonly [ModeratorAlert]): string => alert.subject),
        ).toStrictEqual([
            "Sticky Manager's thread configs break rules it now checks",
            "Sticky Manager is running more than 10 managed threads",
        ]);
    });
});

describe(configPageNotice, (): void => {
    it("says when and why the page stopped being read, and where to manage threads now", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(configPageNotice(NOW)).toBe(
            "Sticky Manager stopped reading this page on 2026-11-20 (version 2.0.0). Manage threads from the subreddit's mod menu: Sticky Manager threads, with Sticky Manager help beside it. The thread configs as they stood are on stickymgr/backup and in this page's history.",
        );
    });
});
