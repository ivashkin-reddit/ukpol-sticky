import { redis } from "@devvit/web/server";
import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { configurationPorts, rotationPorts } from "../src/composition/ports.js";
import { readThreadConfigsText } from "../src/configuration/index.js";
import { CONFIG, fromBlocks, NEXT, PAGE, UPGRADE } from "./support/blocksUpgrade.js";
import { listRefreshCheckCrons, listRefreshJobs, submitPostAt, TEST_APP_SLUG } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { readHarnessHighlights, writeHarnessHighlights } from "./support/harnessHighlights.js";
import { readChanges } from "./support/harnessManagement.js";
import { addHarnessComment, readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

const OPTIONS = { timeout: 5000 };
const JOB = { name: "RefreshStickyPosts", data: { configName: "weekly" } };
const REFRESH = "/internal/jobs/refresh";
const BACKUP = "stickymgr/backup";

type PendingJob = Readonly<{ data: Readonly<Record<string, unknown>> | undefined; runAt: string }>;
async function jobs(): Promise<readonly PendingJob[]> {
    return (await listRefreshJobs()).map(
        ({
            data,
            runAt,
        }: Readonly<{ data?: Readonly<Record<string, unknown>> | undefined; runAt: Date }>): PendingJob => ({
            data: { ...data, deliveryId: typeof data?.["deliveryId"] },
            runAt: runAt.toISOString(),
        }),
    );
}

async function liveWeekly({ context }: Pick<HarnessWorld, "context">): Promise<string> {
    const id = await rotationPorts(context).livePosts.get("weekly");
    if (id === undefined) {
        throw new Error("Missing live post for weekly");
    }
    return id;
}

describe("upgrades from Blocks 1.0.4 and 1.0.5 to Web", (): void => {
    devvitIt(
        "replaces the global schedule once and preserves the current weekly post and slot",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await fromBlocks();
            const pins = [{ postId: asPostId("t3_unrelated") }, { postId: asPostId(postId) }];
            await writeHarnessHighlights(pins);
            const ports = rotationPorts(world.context);

            await expect(
                world.deliverTwice("/internal/triggers/app-upgrade", { type: "AppUpgrade" }),
            ).resolves.toStrictEqual([200, 200]);

            vi.setSystemTime(new Date("2027-01-05T12:43:00Z"));
            await world.deliver("/internal/jobs/refresh-check", { name: "RefreshCheck" });

            expect({
                crons: await listRefreshCheckCrons(),
                pending: await jobs(),
                completed: await ports.refreshCheckRuns.lastCompleted(),
                retired: await Promise.all([
                    redis.get("AppliedThreadConfigs"),
                    redis.exists("RefreshStatus"),
                    redis.get("LastRevision"),
                ]),
            }).toStrictEqual({
                crons: ["43 * * * *"],
                pending: [{ data: { ...JOB.data, deliveryId: "string" }, runAt: NEXT }],
                completed: new Date("2027-01-05T12:43:00Z"),
                retired: [undefined, 0, undefined],
            });
            expect({
                moves: (await readChanges(world.context, "move")).length,
                settings: world.wiki.settings(BACKUP),
                saved: readThreadConfigsText(world.wiki.revisions(BACKUP).at(-1)?.content ?? ""),
                revisions: world.wiki.revisions("stickymgr/config").length,
            }).toStrictEqual({
                moves: 1,
                settings: { permLevel: 2, listed: true },
                saved: { kind: "valid", configs: [CONFIG] },
                revisions: 2,
            });
            expect({
                live: await ports.livePosts.all(),
                cap: await ports.livePosts.getCommentCap(postId),
                pins: await readHarnessHighlights(),
            }).toStrictEqual({ live: { weekly: postId }, cap: 500, pins });
            expect(world.submitPost).not.toHaveBeenCalled();
        },
    );

    devvitIt(
        "retries a blocked wiki move hourly without applying a late edit or replacing the live post",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await fromBlocks();
            silenceConsole("error");
            silenceConsole("warn");
            const config = configurationPorts(world.context);
            const rotation = rotationPorts(world.context);
            const subjects = (): readonly string[] =>
                world.createModInboxConversation.mock.calls.map(
                    ([message]: readonly [Readonly<{ subject: string }>]): string => message.subject,
                );
            const denied = new Error("Cannot change wiki visibility");
            vi.spyOn(world.context.reddit, "updateWikiPageSettings")
                .mockRejectedValueOnce(denied)
                .mockRejectedValueOnce(denied);

            // AppUpgrade can succeed at the transport level while the migration remains pending.
            await expect(
                world.deliverTwice("/internal/triggers/app-upgrade", { type: "AppUpgrade" }),
            ).resolves.toStrictEqual([200, 200]);
            expect({
                applied: await config.migrationLog.applied(),
                notice: (await config.retirement.read())?.noticeWritten,
                activePage: world.wiki.revisions("stickymgr/config").at(-1)?.content,
                backup: world.wiki.revisions(BACKUP).map((revision): string => revision.content),
                alerts: subjects(),
                pending: await jobs(),
            }).toStrictEqual({
                applied: new Set(["refresh-records-per-thread"]),
                notice: false,
                activePage: PAGE,
                backup: ["# Sticky Manager's backup of its thread configs."],
                alerts: ["Sticky Manager could not finish upgrading"],
                pending: [{ data: { ...JOB.data, deliveryId: "string" }, runAt: NEXT }],
            });

            world.wiki.write("stickymgr/config", PAGE.replace("Welcome", "Edit during outage"), {
                author: "mod_user",
                reason: "Late edit",
            });
            const hour = new Date("2027-01-05T12:43:00.000Z");
            vi.setSystemTime(hour);

            await expect(
                world.deliverTwice("/internal/jobs/refresh-check", { name: "RefreshCheck" }),
            ).resolves.toStrictEqual([200, 200]);
            expect({
                applied: await config.migrationLog.applied(),
                notice: (await config.retirement.read())?.noticeWritten,
                moves: (await readChanges(world.context, "move")).length,
                wiki: world.wiki.revisions("stickymgr/config").length,
                settings: world.wiki.settings(BACKUP),
                backups: world.wiki.revisions(BACKUP).length,
                saved: readThreadConfigsText(world.wiki.revisions(BACKUP).at(-1)?.content ?? ""),
                alerts: subjects(),
            }).toStrictEqual({
                applied: new Set(["refresh-records-per-thread", "retire-config-page"]),
                notice: true,
                moves: 1,
                wiki: 3,
                settings: { permLevel: 2, listed: true },
                backups: 2,
                saved: { kind: "valid", configs: [CONFIG] },
                alerts: ["Sticky Manager could not finish upgrading", "An edit to stickymgr/config was not applied"],
            });
            expect({
                live: await rotation.livePosts.all(),
                completed: await rotation.refreshCheckRuns.lastCompleted(),
                pending: await jobs(),
                published: world.submitPost.mock.calls.length,
            }).toStrictEqual({
                live: { weekly: postId },
                completed: hour,
                pending: [{ data: { ...JOB.data, deliveryId: "string" }, runAt: NEXT }],
                published: 0,
            });
        },
    );

    devvitIt(
        "rotates once on the first Sunday after migration and keeps the previous sticky slot",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await fromBlocks();
            const unrelated = asPostId("t3_unrelated");
            await writeHarnessHighlights([{ postId: unrelated }, { postId: asPostId(postId) }]);
            await world.deliver("/internal/triggers/app-upgrade", { type: "AppUpgrade" });
            vi.setSystemTime(new Date(NEXT));

            await expect(world.deliverTwice(REFRESH, JOB)).resolves.toStrictEqual([200, 200]);

            const { livePosts, posts } = rotationPorts(world.context);
            const successor = await liveWeekly(world);
            const notes = await readHarnessComments(postId);
            const replacement = await posts.get(successor);

            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: "testsub",
                title: CONFIG.title,
                text: CONFIG.body,
            });
            expect((await readHarnessHighlights()).map((entry): string => entry.postId)).toStrictEqual([
                unrelated,
                successor,
            ]);
            expect({
                replaced: successor !== postId,
                oldCap: await livePosts.getCommentCap(postId),
                newCap: await livePosts.getCommentCap(successor),
                locked: (await readHarnessPostState(postId)).locked,
                notes: notes.length,
                sticky: notes[0]?.sticky,
                next: await jobs(),
            }).toStrictEqual({
                replaced: true,
                oldCap: undefined,
                newCap: 500,
                locked: true,
                notes: 1,
                sticky: true,
                next: [{ data: { ...JOB.data, deliveryId: "string" }, runAt: "2027-01-17T02:00:05.000Z" }],
            });
            expect(notes[0]?.text).toBe(`Continue in [Weekly discussion](${replacement.permalink})`);
        },
    );

    devvitIt(
        "finishes a Blocks handover with its existing end note even on duplicate delivery",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await fromBlocks();
            const oldPostId = await submitPostAt("2026-12-27T02:00:05Z", CONFIG.title, CONFIG.body);
            vi.setSystemTime(new Date(UPGRADE));
            const note = await addHarnessComment(oldPostId, "The prior end note", TEST_APP_SLUG);
            await redis.hSet("PendingHandovers", {
                weekly: JSON.stringify({ newPostId: postId, oldPostId, endNoteId: note.id }),
            });
            const before = asPostId("t3_first");
            const after = asPostId("t3_event");
            await writeHarnessHighlights([
                { postId: before, highlightLabel: "ANNOUNCEMENT" },
                { postId: asPostId(postId) },
                { postId: after, highlightLabel: "EVENT" },
            ]);
            await world.deliver("/internal/triggers/app-upgrade", { type: "AppUpgrade" });

            await expect(jobs()).resolves.toStrictEqual([
                { data: { ...JOB.data, deliveryId: "string" }, runAt: "2027-01-05T12:00:05.000Z" },
            ]);

            vi.setSystemTime(new Date("2027-01-05T12:00:05Z"));

            await expect(world.deliverTwice(REFRESH, JOB)).resolves.toStrictEqual([200, 200]);
            await expect(readHarnessComments(oldPostId)).resolves.toStrictEqual([
                { id: note.id, postId: oldPostId, text: "The prior end note", distinguished: true, sticky: true },
            ]);
            await expect(readHarnessPostState(oldPostId)).resolves.toMatchObject({ locked: true });

            const { livePosts } = rotationPorts(world.context);

            expect({
                live: await livePosts.all(),
                pins: await readHarnessHighlights(),
                handover: await livePosts.handovers(),
                published: world.submitPost.mock.calls.length,
                pending: await jobs(),
            }).toStrictEqual({
                live: { weekly: postId },
                pins: [
                    { postId: before, highlightLabel: "ANNOUNCEMENT" },
                    { postId: asPostId(postId), highlightLabel: "MEGATHREAD" },
                    { postId: after, highlightLabel: "EVENT" },
                ],
                handover: {},
                published: 0,
                pending: [{ data: { ...JOB.data, deliveryId: "string" }, runAt: NEXT }],
            });
        },
    );
});
