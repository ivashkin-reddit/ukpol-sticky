import { reddit, redis } from "@devvit/web/server";
import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect } from "vitest";
import { configurationPorts, rotationPorts } from "../src/composition.js";
import { fingerprint } from "../src/configuration/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { livePostToken, summaryToken } from "../src/threadTokens.js";
import { listBackupJobs } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import {
    managedWorld,
    MANAGED_REGULAR_MT as REGULAR_MT,
    readChanges,
    readStoredThreadConfigs,
    refreshJobsFor,
    storedThread as stored,
    threadFormBody,
} from "./support/harnessManagement.js";
import type { HarnessRevision } from "./support/harnessWiki.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// The threads forms on Devvit's harness: requests delivered to the real routes, run with the real adapters, read back
// through them. Devvit may deliver a form's submission twice, so the saves are delivered twice.

describe("the thread form on the harness", (): void => {
    devvitIt(
        "saves a submission delivered twice once: one entry, one pending refresh, one backup page job",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world } = await managedWorld([REGULAR_MT]);
            const body = threadFormBody(REGULAR_MT, { title: "New title" });

            const first = await world.deliver("/internal/forms/thread", body);
            const second = await world.deliver("/internal/forms/thread", body);

            expect([first.body, second.body]).toStrictEqual([
                { showToast: "Saved regular-mt: title. Its live post updates in a few seconds." },
                { showToast: "Saved regular-mt." },
            ]);
            await expect(stored(world.context, "regular-mt")).resolves.toMatchObject({ title: "New title" });
            await expect(readChanges(world.context, "thread")).resolves.toHaveLength(1);
            await expect(refreshJobsFor("regular-mt")).resolves.toHaveLength(1);
            await expect(listBackupJobs()).resolves.toHaveLength(1);
        },
    );

    devvitIt(
        "writes the saved list to the backup page when the change's backup page job runs",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { world } = await managedWorld([REGULAR_MT]);
            await world.deliver("/internal/forms/thread", threadFormBody(REGULAR_MT, { title: "New title" }));

            const job = await world.deliver("/internal/jobs/backup-page", { name: "WriteBackupPage" });

            expect(job).toStrictEqual({ status: 200, body: { status: "ok" } });
            // The first revision makes the page, the second holds the thread configs.
            expect(
                world.wiki
                    .revisions("stickymgr/backup")
                    .map((revision: HarnessRevision): boolean => revision.content.includes("New title")),
            ).toStrictEqual([false, true]);
        },
    );

    devvitIt(
        "pauses a thread, stopping its refreshes but keeping its live post, then resumes it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            await world.deliver("/internal/forms/thread", threadFormBody(REGULAR_MT, { title: "New title" }));
            const saved = await stored(world.context, "regular-mt");

            await world.deliver(
                "/internal/forms/thread",
                threadFormBody(saved ?? REGULAR_MT, { then: ["save-pause"] }),
            );

            await expect(refreshJobsFor("regular-mt")).resolves.toHaveLength(0);
            await expect(rotationPorts(world.context).livePosts.get("regular-mt")).resolves.toBe(postId);

            const paused = await stored(world.context, "regular-mt");
            await world.deliver(
                "/internal/forms/thread",
                threadFormBody(paused ?? REGULAR_MT, { then: ["save-resume"] }),
            );

            await expect(stored(world.context, "regular-mt")).resolves.toMatchObject({ enabled: true });
            await expect(refreshJobsFor("regular-mt")).resolves.toHaveLength(1);
        },
    );
});

describe("the delete and add forms on the harness", (): void => {
    devvitIt(
        "deletes a thread, forgetting its live post, comment cap and applied version, and leaves the post as it is",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            const rotation = rotationPorts(world.context);
            await rotation.livePosts.storeCommentCap(postId, 500);
            await rotation.appliedThreadConfigs.record(REGULAR_MT);
            const body = { thread: threadFormBody(REGULAR_MT)["thread"], confirm: ["delete"] };

            await expect(world.deliverTwice("/internal/forms/delete-thread", body)).resolves.toStrictEqual([200, 200]);
            await expect(rotation.livePosts.get("regular-mt")).resolves.toBeUndefined();
            await expect(rotation.livePosts.getCommentCap(postId)).resolves.toBeUndefined();
            await expect(rotation.appliedThreadConfigs.configNames()).resolves.toStrictEqual([]);
            await expect(reddit.getPostById(asPostId(postId))).resolves.toMatchObject({ locked: false });
        },
    );

    devvitIt(
        "refuses an eleventh running thread beside Start, and adds it paused",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const ten = Array.from({ length: 10 }, (_unused: unknown, index: number): ThreadConfig => ({
                ...REGULAR_MT,
                name: `t${String(index)}`,
                slot: null,
                sticky: false,
            }));
            const { world } = await managedWorld(ten);
            silenceConsole("warn");
            const add = {
                name: "wc-12",
                title: "World Cup",
                frequency: ["comment-cap"],
                maxComments: 2000,
                pin: ["none"],
                lockOnRefresh: false,
                body: "Match body",
                start: ["running"],
            };

            const refused = await world.deliver("/internal/forms/add-thread", add);
            await world.deliverTwice("/internal/forms/add-thread", { ...add, start: ["paused"] });

            expect(refused.body).toHaveProperty(
                // Start, the add form's last field, after the age limit and the final note.
                ["showForm", "form", "fields", 11, "helpText"],
                "11 managed threads would run. At most 10 managed threads can run at once.",
            );
            await expect(stored(world.context, "wc-12")).resolves.toMatchObject({ enabled: false });
        },
    );
});

/** wc-12, paused, as YAML in the backup page's format. */
const WC_12_YAML = ["name: wc-12", "enabled: false", "title: World Cup", "maxComments: 2000", "body: Match body"].join(
    "\n",
);

describe("own text, import and restore on the harness", (): void => {
    devvitIt("sets a live post's own text once, which a refresh then keeps", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { world, postId } = await managedWorld([REGULAR_MT]);
        const body = { livePost: [livePostToken(fingerprint("Body"), postId, "regular-mt")], text: "Own text" };

        const first = await world.deliver("/internal/forms/live-post-text", body);
        const second = await world.deliver("/internal/forms/live-post-text", body);
        await world.deliver("/internal/jobs/refresh", {
            name: "RefreshStickyPosts",
            data: { configName: "regular-mt" },
        });

        expect([first.body, second.body]).toStrictEqual([
            { showToast: "Set the text of regular-mt's live post. Refreshes keep it until the next rotation." },
            { showToast: "Nothing to change." },
        ]);
        await expect(rotationPorts(world.context).livePosts.getOwnText(postId)).resolves.toMatchObject({
            moderator: "mod_user",
        });
        await expect(readChanges(world.context, "ownText")).resolves.toHaveLength(1);
        await expect(reddit.getPostById(asPostId(postId))).resolves.toMatchObject({ body: "Own text" });
    });

    devvitIt(
        "imports a paste once; the same summary confirmed again shows a fresh one",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { world } = await managedWorld([REGULAR_MT]);
            const summary = await world.deliver("/internal/forms/import", { source: ["paste"], yaml: WC_12_YAML });
            const { listFingerprint } = await configurationPorts(world.context).threadConfigStore.read();
            const confirm = {
                summaryOf: [summaryToken(listFingerprint, fingerprint(WC_12_YAML), "paste")],
                yaml: WC_12_YAML,
                next: ["replace"],
            };

            const first = await world.deliver("/internal/forms/import-summary", confirm);
            const second = await world.deliver("/internal/forms/import-summary", confirm);

            expect([summary.body, first.body]).toMatchObject([
                { showForm: { name: "importSummaryForm" } },
                { showToast: "Imported thread configs: added 1, deleted 1." },
            ]);
            expect(second.body).toHaveProperty(
                ["showForm", "form", "description"],
                "What importing this source would change. The threads changed since this summary: this is what it would do now. Nothing changes until you choose Replace all thread configs.",
            );
            await expect(readStoredThreadConfigs(world.context)).resolves.toMatchObject([{ name: "wc-12" }]);
            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(1);
        },
    );

    devvitIt(
        "keeps a thread an import leaves unchanged applied, though the import stores its keys in another order",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { world } = await managedWorld([REGULAR_MT]);
            const applied = rotationPorts(world.context).appliedThreadConfigs;
            await applied.record(REGULAR_MT);
            // regular-mt as the backup page writes it, sticky before slot, beside a new paused thread.
            const yaml = [
                "name: regular-mt",
                "enabled: true",
                "title: Weekly megathread",
                "frequency: sundays",
                'postTime: "16:00"',
                "sticky: true",
                "slot: 1",
                "maxComments: 500",
                "body: Body",
                "---",
                WC_12_YAML,
            ].join("\n");
            const { listFingerprint } = await configurationPorts(world.context).threadConfigStore.read();

            await world.deliver("/internal/forms/import-summary", {
                summaryOf: [summaryToken(listFingerprint, fingerprint(yaml), "paste")],
                yaml,
                next: ["replace"],
            });

            const imported = await stored(world.context, "regular-mt");

            expect(Object.keys(imported ?? {})).not.toStrictEqual(Object.keys(REGULAR_MT));
            await expect(stored(world.context, "wc-12")).resolves.toMatchObject({ enabled: false });
            await expect(applied.matches(imported ?? REGULAR_MT)).resolves.toBe(true);
        },
    );

    devvitIt(
        "leaves the backup untouched after two installs, the hourly check and a backup job",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            freezeDate("2026-11-15T10:00:00Z");
            silenceConsole("log");
            const world = createHarnessWorld(undefined);
            const backup = [WC_12_YAML, "---", WC_12_YAML.replaceAll("wc-12", "wc-13")].join("\n");
            world.wiki.write("stickymgr/backup", backup, { author: "ukpol-sticky", reason: "Backup" });

            await expect(
                world.deliverTwice("/internal/triggers/app-install", { type: "AppInstall" }),
            ).resolves.toStrictEqual([200, 200]);

            await world.deliver("/internal/jobs/refresh-check", { name: "RefreshCheck" });
            await world.deliver("/internal/jobs/backup-page", { name: "WriteBackupPage" });

            expect([
                await redis.get("Configuration"),
                await readChanges(world.context, "replace"),
                await refreshJobsFor("wc-12"),
                await refreshJobsFor("wc-13"),
            ]).toStrictEqual([undefined, [], [], []]);
            expect(world.submitPost).not.toHaveBeenCalled();
            await expect(configurationPorts(world.context).backupPage.read()).resolves.toMatchObject({
                content: backup,
            });
            await expect(redis.hKeys("AppliedMigrations")).resolves.toStrictEqual([
                "refresh-records-per-thread",
                "retire-config-page",
            ]);
        },
    );
});
