import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { readThreadConfigsText } from "../src/configuration/index.js";
import { CONFIG, fromBlocks, NEXT } from "./support/blocksUpgrade.js";
import { listRefreshJobs } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { defaults, shownForm } from "./support/formFields.js";
import { readChanges, readStoredThreadConfigs } from "./support/harnessManagement.js";
import type { HarnessRevision } from "./support/harnessWiki.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// The 2.0.0 upgrade on Devvit's harness: the thread configs move off stickymgr/config into the app, once, however
// often the upgrade is delivered, and the page is left with a notice pointing moderators to the threads menu.

const OVER_TEN = "Sticky Manager is running more than 10 managed threads";

/** A running thread config named `name`, at its comment cap, unpinned, as YAML on the config page. */
function threadYaml(name: string): string {
    return [`name: ${name}`, "enabled: true", `title: ${name}`, "maxComments: 200", "body: Hello world"].join("\n");
}

function pageOf(names: readonly string[]): string {
    return names.map(threadYaml).join("\n---\n");
}

/** A world at 10:00 whose config page holds `names`, at a revision the app has not applied. */
function worldWithPage(names: readonly string[]): HarnessWorld {
    freezeDate("2026-11-15T10:00:00Z");
    silenceConsole("log");
    silenceConsole("warn");
    return createHarnessWorld(pageOf(names));
}

/** The subjects of the moderator alerts sent, as modmail received them. */
function subjectsSent(calls: readonly (readonly [Readonly<{ subject: string }>])[]): readonly string[] {
    return calls.map(([options]: readonly [Readonly<{ subject: string }>]): string => options.subject);
}

function authors(revisions: readonly HarnessRevision[]): readonly string[] {
    return revisions.map((revision: HarnessRevision): string => revision.author);
}

describe("the 2.0.0 upgrade on the harness", (): void => {
    devvitIt(
        "keeps Pause all when a delayed final wiki revision would restart the thread",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await fromBlocks();
            silenceConsole("error");
            silenceConsole("warn");
            world.wiki.write("stickymgr/config", JSON.stringify({ ...CONFIG, postTime: "06:15" }), {
                author: "mod_user",
                reason: "Change the Sunday time",
            });
            vi.spyOn(world.context.reddit, "getWikiPage").mockRejectedValueOnce(new Error("Page unavailable"));
            const upgrade = "/internal/triggers/app-upgrade";
            await world.deliver(upgrade, { type: "AppUpgrade" });

            await expect(redis.get("ConfigPageRetired")).resolves.toBeUndefined();

            const route = "/internal/forms/threads";
            const { body } = await world.deliver(route, { open: ["action:pauseAll"] });
            await world.deliver(route, { ...defaults(shownForm(body)?.fields ?? []), decision: ["pause"] });
            const paused = [{ ...CONFIG, enabled: false }];

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual(paused);

            vi.setSystemTime(new Date("2027-01-05T12:43:00Z"));
            await world.deliver("/internal/jobs/refresh-check", { name: "RefreshCheck" });
            await world.deliver(upgrade, { type: "AppUpgrade" });

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual(paused);
            expect(readThreadConfigsText(world.wiki.revisions("stickymgr/backup").at(-1)?.content ?? "")).toStrictEqual(
                {
                    kind: "valid",
                    configs: paused,
                },
            );

            vi.setSystemTime(new Date("2027-01-10T07:00:00Z"));
            await world.deliver("/internal/jobs/refresh", {
                name: "RefreshStickyPosts",
                data: { configName: CONFIG.name },
            });

            expect({
                active: await rotationPorts(world.context).livePosts.all(),
                published: world.submitPost.mock.calls.length,
                alerts: subjectsSent(world.createModInboxConversation.mock.calls),
            }).toStrictEqual({
                active: { weekly: postId },
                published: 0,
                alerts: [
                    "Sticky Manager could not finish upgrading",
                    "Your last edit to stickymgr/config was not applied",
                ],
            });
        },
    );

    devvitIt(
        "keeps the accepted settings and schedule when the last wiki edit is a scalar",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { world, postId } = await fromBlocks();
            world.wiki.write("stickymgr/config", "false", { author: "mod_user", reason: "Incomplete edit" });

            await expect(
                world.deliverTwice("/internal/triggers/app-upgrade", { type: "AppUpgrade" }),
            ).resolves.toStrictEqual([200, 200]);

            vi.setSystemTime(new Date("2027-01-05T12:43:00Z"));
            await world.deliver("/internal/jobs/refresh-check", { name: "RefreshCheck" });

            expect({
                stored: await readStoredThreadConfigs(world.context),
                saved: readThreadConfigsText(world.wiki.revisions("stickymgr/backup").at(-1)?.content ?? ""),
                active: await rotationPorts(world.context).livePosts.all(),
                pending: (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string =>
                    job.runAt.toISOString(),
                ),
                published: world.submitPost.mock.calls.length,
                alerts: subjectsSent(world.createModInboxConversation.mock.calls),
            }).toStrictEqual({
                stored: [CONFIG],
                saved: { kind: "valid", configs: [CONFIG] },
                active: { weekly: postId },
                pending: [NEXT],
                published: 0,
                alerts: ["Your last edit to stickymgr/config was not applied"],
            });
        },
    );

    devvitIt(
        "moves the config page's thread configs into the app once, however often it is delivered",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const world = worldWithPage(["daily-thread", "weekly-thread"]);
            await redis.set("LastRevision", "an-older-revision");
            await redis.set("LastRejectedRevision", "a-rejected-revision");

            await world.deliverTwice("/internal/triggers/app-upgrade", { type: "AppUpgrade" });
            await world.deliver("/internal/triggers/app-upgrade", { type: "AppUpgrade" });

            await expect(readStoredThreadConfigs(world.context)).resolves.toMatchObject([
                { name: "daily-thread" },
                { name: "weekly-thread" },
            ]);
            await expect(readChanges(world.context, "move")).resolves.toHaveLength(1);
            await expect(
                Promise.all([
                    redis.get("LastRevision"),
                    redis.get("LastRejectedRevision"),
                    redis.exists("ConfigPageRetired"),
                ]),
            ).resolves.toStrictEqual([undefined, undefined, 1]);
            // The page as a moderator left it, then the notice, once.
            expect(authors(world.wiki.revisions("stickymgr/config"))).toStrictEqual(["mod_user", "ukpol-sticky"]);
            expect(world.wiki.settings("stickymgr/backup")).toStrictEqual({ permLevel: 2, listed: true });
        },
    );

    devvitIt(
        "leaves the page's notice, and stores nothing new, after a moderator edits the page",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const world = worldWithPage(["daily-thread"]);
            await world.deliver("/internal/triggers/app-upgrade", { type: "AppUpgrade" });
            world.wiki.write("stickymgr/config", pageOf(["daily-thread", "late-thread"]), {
                author: "mod_user",
                reason: "",
            });

            await world.deliver("/internal/jobs/refresh-check", { name: "RefreshCheck" });

            await expect(readStoredThreadConfigs(world.context)).resolves.toMatchObject([{ name: "daily-thread" }]);
        },
    );

    devvitIt(
        "alerts moderators once when the move leaves more than ten running, not again at the refresh check",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const twelve = Array.from({ length: 12 }, (_unused: unknown, index: number): string => `t${String(index)}`);
            const world = worldWithPage(twelve);

            await world.deliverTwice("/internal/triggers/app-upgrade", { type: "AppUpgrade" });
            await world.deliver("/internal/jobs/refresh-check", { name: "RefreshCheck" });

            await expect(readStoredThreadConfigs(world.context)).resolves.toHaveLength(12);
            expect(
                subjectsSent(world.createModInboxConversation.mock.calls).filter(
                    (subject: string): boolean => subject === OVER_TEN,
                ),
            ).toHaveLength(1);
        },
    );
});
