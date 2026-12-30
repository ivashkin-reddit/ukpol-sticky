import { redis } from "@devvit/web/server";
import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { bindThreads } from "../src/composition/index.js";
import { configurationPorts } from "../src/composition/ports.js";
import { writeBackup } from "../src/configuration/index.js";
import { onImportForm, onImportSummaryForm } from "../src/ui/threads/imports/importThreads.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { fieldNamed } from "./support/formFields.js";
import {
    MANAGED_REGULAR_MT,
    readStoredThreadConfigs,
    readChanges,
    refreshJobsFor,
} from "./support/harnessManagement.js";
import { harnessRevisionId } from "./support/harnessWiki.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const TEST_OPTIONS = { timeout: 5000 };
const BACKUP = "stickymgr/backup";
const SOURCE = `rev:${harnessRevisionId(1)}`;
const AUTHOR = { author: "ukpol-sticky", reason: "Backup" };
const HEADER = "# Sticky Manager's backup of its thread configs.";
const YAML = [
    HEADER,
    "name: weekly",
    "enabled: true",
    "sunset: true",
    "title: Discussion",
    "slot: 2",
    "maxComments: 20",
    "body: Test",
    "---",
    "name: ended",
    "enabled: false",
    "ended: true",
    "title: Closed",
    "maxComments: 10",
    "body: Old",
].join("\n");

function decision(response: UiResponse, next: string): Readonly<{ summaryOf: string; next: string; yaml: undefined }> {
    const value = fieldNamed(response.showForm?.form.fields ?? [], "summaryOf")?.defaultValue;
    if (!Array.isArray(value) || typeof value[0] !== "string") {
        throw new Error("Expected a recovery summary");
    }
    return { summaryOf: value[0], next, yaml: undefined };
}

async function open(
    world: Pick<HarnessWorld, "wiki" | "deliver" | "context">,
    source: string = SOURCE,
): Promise<UiResponse> {
    silenceConsole("log");
    world.wiki.write(BACKUP, YAML, AUTHOR);
    await world.deliver("/internal/triggers/app-install", { type: "AppInstall" });
    return await onImportForm({ source, yaml: undefined }, bindThreads(world.context));
}

describe("backup recovery", (): void => {
    devvitIt(
        "drops the old fingerprint before Reddit can accept a new backup",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            silenceConsole("error");
            const world = createHarnessWorld(undefined);
            const ports = configurationPorts(world.context);
            await seedThreadConfigs([MANAGED_REGULAR_MT]);
            await writeBackup(ports, new Date());
            await seedThreadConfigs([{ ...MANAGED_REGULAR_MT, title: "Next" }]);
            vi.spyOn(ports.backupState, "recordWritten").mockRejectedValueOnce(new Error("interrupted"));

            await expect(writeBackup(ports, new Date())).resolves.toBe("failed");
            await expect(ports.backupState.read()).resolves.toMatchObject({ fingerprint: undefined });

            await seedThreadConfigs([MANAGED_REGULAR_MT]);

            await expect(writeBackup(configurationPorts(world.context), new Date())).resolves.toBe("written");
        },
    );
});

describe("reinstall recovery", (): void => {
    devvitIt(
        "keeps unreadable settings intact and asks for a non-empty recovery source",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const world = createHarnessWorld(undefined);
            await redis.set("Configuration", "{}");
            const response = await world.deliver("/internal/forms/import", { source: ["paste"], yaml: "# no threads" });

            expect(JSON.stringify(response.body)).toContain("at least one thread");
            await expect(redis.get("Configuration")).resolves.toBe("{}");
        },
    );

    devvitIt(
        "restores paused by default and preserves ended threads, sunsets and slots",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const world = createHarnessWorld(undefined);
            const preview = await open(world);

            expect(fieldNamed(preview.showForm?.form.fields ?? [], "next")?.defaultValue).toStrictEqual([
                "restorePaused",
            ]);

            await onImportSummaryForm(decision(preview, "restorePaused"), bindThreads(world.context));

            await expect(readStoredThreadConfigs(world.context)).resolves.toMatchObject([
                { name: "weekly", enabled: false, sunset: true, slot: 2 },
                { name: "ended", enabled: false, ended: true },
            ]);
            await expect(refreshJobsFor("weekly")).resolves.toHaveLength(0);
            expect(world.submitPost).not.toHaveBeenCalled();
        },
    );
    devvitIt(
        "requires a second decision before restarting, then accepts a double delivery once",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = createHarnessWorld(undefined);
            const preview = await open(world);
            const review = await onImportSummaryForm(decision(preview, "reviewRestart"), bindThreads(world.context));

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([]);
            expect(review.showForm?.form.description).toContain("weekly");

            const confirm = decision(review, "confirmRestart");
            await onImportSummaryForm(confirm, bindThreads(world.context));
            await onImportSummaryForm(confirm, bindThreads(world.context));

            await expect(readStoredThreadConfigs(world.context)).resolves.toMatchObject([
                { name: "weekly", enabled: true },
                { name: "ended", enabled: false },
            ]);
            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(1);
            await expect(refreshJobsFor("weekly")).resolves.toHaveLength(1);
        },
    );

    devvitIt(
        "never accepts restart directly from the first preview or after a change of revision",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = createHarnessWorld(undefined);
            const preview = await open(world);
            await onImportSummaryForm(decision(preview, "confirmRestart"), bindThreads(world.context));

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([]);

            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(0);
            await expect(refreshJobsFor("weekly")).resolves.toHaveLength(0);
            expect(world.submitPost).not.toHaveBeenCalled();

            const review = await onImportSummaryForm(decision(preview, "reviewRestart"), bindThreads(world.context));
            world.wiki.write(BACKUP, `${YAML}\n# changed`, AUTHOR);
            await onImportSummaryForm(decision(review, "confirmRestart"), bindThreads(world.context));

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([]);
        },
    );
    devvitIt("respects an empty list saved after recovery began", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const world = createHarnessWorld(undefined);
        const preview = await open(world);
        await seedThreadConfigs([]);
        await onImportSummaryForm(decision(preview, "restorePaused"), bindThreads(world.context));

        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([]);
        await expect(readChanges(world.context, "replace")).resolves.toHaveLength(0);
        await expect(refreshJobsFor("weekly")).resolves.toHaveLength(0);
        expect(world.submitPost).not.toHaveBeenCalled();
    });
    devvitIt(
        "only starts fresh after acknowledging the existing revision and keeps wiki history",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const world = createHarnessWorld(undefined);
            const preview = await open(world, "fresh");

            expect(preview.showForm?.form.description).toContain("supersede");
            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(0);

            const confirm = decision(preview, "confirmFresh");
            await onImportSummaryForm(confirm, bindThreads(world.context));
            await onImportSummaryForm(confirm, bindThreads(world.context));
            await world.deliver("/internal/jobs/backup-page", { name: "WriteBackupPage" });

            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(1);
            expect(world.wiki.revisions(BACKUP)[0]?.content).toBe(YAML);
        },
    );
    devvitIt(
        "permits eleven paused definitions but refuses to restart eleven",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const world = createHarnessWorld(undefined);
            const docs = Array.from(
                { length: 11 },
                (_unused, index): string =>
                    `name: t${String(index)}\nenabled: true\ntitle: Thread\nmaxComments: 20\nbody: Body`,
            );
            world.wiki.write(BACKUP, [HEADER, ...docs].join("\n---\n"), AUTHOR);
            const preview = await onImportForm({ source: SOURCE, yaml: undefined }, bindThreads(world.context));
            const review = await onImportSummaryForm(decision(preview, "reviewRestart"), bindThreads(world.context));
            await onImportSummaryForm(decision(review, "confirmRestart"), bindThreads(world.context));

            await expect(readStoredThreadConfigs(world.context)).resolves.toHaveLength(0);

            await onImportSummaryForm(decision(preview, "restorePaused"), bindThreads(world.context));
            const saved = await readStoredThreadConfigs(world.context);

            expect(saved).toHaveLength(11);
            expect(saved.some((config): boolean => config.enabled)).toBe(false);
        },
    );

    devvitIt("refuses a stale restore after a competing paused restore", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = createHarnessWorld(undefined);
        const preview = await open(world);
        const review = await onImportSummaryForm(decision(preview, "reviewRestart"), bindThreads(world.context));
        await onImportSummaryForm(decision(preview, "restorePaused"), bindThreads(world.context));
        await onImportSummaryForm(decision(review, "confirmRestart"), bindThreads(world.context));

        await expect(refreshJobsFor("weekly")).resolves.toHaveLength(0);
        await expect(readChanges(world.context, "replace")).resolves.toHaveLength(1);
    });
});
