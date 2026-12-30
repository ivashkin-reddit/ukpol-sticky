import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { bindThreads } from "../src/composition/index.js";
import { configurationPorts } from "../src/composition/ports.js";
import { fingerprint, writeBackup } from "../src/configuration/index.js";
import { summaryToken } from "../src/ui/threads/fields/threadTokens.js";
import { onImportForm } from "../src/ui/threads/imports/importThreads.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { fieldNamed } from "./support/formFields.js";
import { MANAGED_REGULAR_MT, readStoredThreadConfigs } from "./support/harnessManagement.js";
import { harnessRevisionId } from "./support/harnessWiki.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const TEST_OPTIONS = { timeout: 5000 };
const BACKUP = "stickymgr/backup";
const SOURCE = `rev:${harnessRevisionId(1)}`;
const AUTHOR = { author: "ukpol-sticky", reason: "Backup" };
const HEADER = "# Sticky Manager's backup of its thread configs.";
const YAML = [HEADER, "name: weekly", "enabled: false", "title: Weekly", "maxComments: 100", "body: Welcome"].join(
    "\n",
);

describe("the first backup page revision", (): void => {
    devvitIt(
        "keeps a draft name out of the setup revision when making the page mod-only fails",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            silenceConsole("log");
            silenceConsole("error");
            const world = createHarnessWorld(undefined);
            const name = "Unannounced event";
            await world.deliver("/internal/forms/add-thread", {
                name,
                title: "Future announcement",
                body: "Editors only",
                start: ["paused"],
                frequency: ["comment-cap"],
                maxComments: 100,
                pin: ["none"],
                lockOnRefresh: true,
            });
            vi.spyOn(world.context.reddit, "updateWikiPageSettings").mockRejectedValueOnce(
                new Error("Permission denied"),
            );
            const ports = configurationPorts(world.context);

            await expect(writeBackup(ports, new Date())).resolves.toBe("failed");
            expect(world.wiki.settings(BACKUP)).toBeUndefined();
            expect(world.wiki.revisions(BACKUP)).toMatchObject([
                { content: HEADER, reason: "Backup page setup only (no settings)" },
            ]);

            await expect(writeBackup(ports, new Date())).resolves.toBe("written");
            expect({
                settings: world.wiki.settings(BACKUP),
                reason: world.wiki.revisions(BACKUP).at(-1)?.reason.includes(name),
            }).toStrictEqual({ settings: { permLevel: 2, listed: true }, reason: true });
        },
    );

    devvitIt(
        "refuses a setup revision with the same label as the first real backup",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            const world = createHarnessWorld(undefined);
            await seedThreadConfigs([MANAGED_REGULAR_MT]);
            world.wiki.write(BACKUP, HEADER, AUTHOR);
            world.wiki.write(BACKUP, YAML, AUTHOR);
            const threads = bindThreads(world.context);
            const setup = await onImportForm({ source: SOURCE, yaml: undefined }, threads);
            const saved = await onImportForm({ source: `rev:${harnessRevisionId(2)}`, yaml: undefined }, threads);

            expect(setup.showForm?.name).toBe("importForm");
            expect(fieldNamed(setup.showForm?.form.fields ?? [], "source")?.helpText).toContain("page setup");
            expect(saved.showForm?.name).toBe("importSummaryForm");
            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([MANAGED_REGULAR_MT]);
        },
    );

    devvitIt(
        "refuses a replace confirmation opened on a setup revision before upgrade",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const world = createHarnessWorld(undefined);
            await seedThreadConfigs([MANAGED_REGULAR_MT]);
            world.wiki.write(BACKUP, HEADER, AUTHOR);
            const { listFingerprint } = await configurationPorts(world.context).threadConfigStore.read();
            const previous = summaryToken(
                listFingerprint,
                fingerprint([harnessRevisionId(1), fingerprint(HEADER)]),
                SOURCE,
            );
            const result = await world.deliver("/internal/forms/import-summary", {
                summaryOf: [previous],
                next: ["replace"],
            });

            expect(result.body).toHaveProperty(["showForm", "name"], "importForm");
            expect(JSON.stringify(result.body)).toContain("page setup");
            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([MANAGED_REGULAR_MT]);
        },
    );

    devvitIt(
        "keeps a setup-only backup out of paused restore after reinstall",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            const world = createHarnessWorld(undefined);
            world.wiki.write(BACKUP, HEADER, AUTHOR);
            await world.deliver("/internal/triggers/app-install", { type: "AppInstall" });
            const preview = await onImportForm({ source: SOURCE, yaml: undefined }, bindThreads(world.context));

            expect(preview.showForm?.name).toBe("importForm");
            expect(preview.showForm?.form.description).toContain("page setup");
            await expect(redis.get("Configuration")).resolves.toBeUndefined();
            expect(world.submitPost).not.toHaveBeenCalled();
        },
    );
});
