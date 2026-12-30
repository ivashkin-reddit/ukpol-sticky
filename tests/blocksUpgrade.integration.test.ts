import { redis, scheduler } from "@devvit/web/server";
import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { readThreadConfigsText } from "../src/configuration/index.js";
import { listRefreshCheckCrons, listRefreshJobs, submitPostAt } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { readHarnessHighlights, writeHarnessHighlights } from "./support/harnessHighlights.js";
import { readChanges } from "./support/harnessManagement.js";
import { addHarnessComment, readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import { harnessRevisionId } from "./support/harnessWiki.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Pin the old wire format independently of Web's writers. Blocks 1.0.4 and 1.0.5 stored one
// applied list, one global status and one unnamed refresh, even for a single weekly discussion.
const OPTIONS = { timeout: 5000 };
const CONFIG = {
    name: "weekly",
    enabled: true,
    title: "Weekly discussion",
    frequency: "sundays",
    postTime: "02:00",
    sticky: true,
    maxComments: 500,
    body: "Welcome",
    endNote: "Continue in {{new post}}",
    lockOnRefresh: true,
};
const PAGE = [
    "name: weekly",
    "enabled: true",
    "title: Weekly discussion",
    "frequency: sundays",
    'postTime: "02:00"',
    "sticky: true",
    "maxComments: 500",
    "body: Welcome",
    "endNote: Continue in {{new post}}",
    "lockOnRefresh: true",
].join("\n");
const LAST = "2027-01-03T02:00:05.000Z";
const NEXT = "2027-01-10T02:00:05.000Z";
const UPGRADE = "2027-01-05T12:00:00.000Z";
const JOB = { name: "RefreshStickyPosts", data: { configName: "weekly" } };
const REFRESH = "/internal/jobs/refresh";
const BACKUP = "stickymgr/backup";

async function fromBlocks(): Promise<Readonly<{ world: HarnessWorld; postId: string }>> {
    freezeDate(LAST);
    silenceConsole("log");
    const world = createHarnessWorld(PAGE);
    const postId = await submitPostAt(LAST, CONFIG.title, CONFIG.body);
    vi.setSystemTime(new Date(UPGRADE));
    await redis.set("Configuration", JSON.stringify([CONFIG]));
    await redis.set("LastRevision", harnessRevisionId(1));
    await redis.set("AppliedThreadConfigs", JSON.stringify([CONFIG]));
    await redis.hSet("StickyPostStore", { weekly: postId });
    await redis.set(`CommentCap:${postId}`, "500");
    await redis.hSet("RefreshStatus", {
        lastRefreshAt: LAST,
        lastRefreshOutcome: "succeeded",
        lastCheckAt: "2027-01-05T11:43:00.000Z",
        nextRefreshAt: NEXT,
    });
    await scheduler.runJob({ name: "RefreshCheck", cron: "43 * * * *" });
    await scheduler.runJob({ name: "RefreshStickyPosts", runAt: new Date(NEXT) });
    return { world, postId };
}

type PendingJob = Readonly<{ data: Readonly<Record<string, unknown>> | undefined; runAt: string }>;
async function jobs(): Promise<readonly PendingJob[]> {
    return (await listRefreshJobs()).map(
        ({
            data,
            runAt,
        }: Readonly<{ data?: Readonly<Record<string, unknown>> | undefined; runAt: Date }>): PendingJob => ({
            data,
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
                pending: [{ data: JOB.data, runAt: NEXT }],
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
                next: [{ data: JOB.data, runAt: "2027-01-17T02:00:05.000Z" }],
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
            const note = await addHarnessComment(oldPostId, "The prior end note");
            await redis.hSet("PendingHandovers", {
                weekly: JSON.stringify({ newPostId: postId, oldPostId, endNoteId: note.id }),
            });
            await writeHarnessHighlights([{ postId: asPostId(postId) }]);
            await world.deliver("/internal/triggers/app-upgrade", { type: "AppUpgrade" });

            await expect(jobs()).resolves.toStrictEqual([{ data: JOB.data, runAt: "2027-01-05T12:00:05.000Z" }]);

            vi.setSystemTime(new Date("2027-01-05T12:00:05Z"));

            await expect(world.deliverTwice(REFRESH, JOB)).resolves.toStrictEqual([200, 200]);
            await expect(readHarnessComments(oldPostId)).resolves.toStrictEqual([
                { id: note.id, postId: oldPostId, text: "The prior end note", distinguished: true, sticky: true },
            ]);
            await expect(readHarnessPostState(oldPostId)).resolves.toMatchObject({ locked: true });

            const { livePosts } = rotationPorts(world.context);

            expect({
                live: await livePosts.all(),
                handover: await livePosts.handovers(),
                published: world.submitPost.mock.calls.length,
                pending: await jobs(),
            }).toStrictEqual({
                live: { weekly: postId },
                handover: {},
                published: 0,
                pending: [{ data: JOB.data, runAt: NEXT }],
            });
        },
    );
});
