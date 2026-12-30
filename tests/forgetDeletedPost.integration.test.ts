import { redis } from "@devvit/web/server";
import { describe, expect } from "vitest";
import { changesPorts, rotationPorts } from "../src/composition/ports.js";
import { forgetDeletedPost } from "../src/rotation/index.js";
import { onCommentDelete, onPostDelete } from "../src/server/triggers.js";
import { describeChanges } from "../src/ui/status/changeText.js";
import { OWN_TEXT_ENTRY } from "./support/changeFixtures.js";
import { HARNESS_CONTEXT } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

describe("stored cleanup", (): void => {
    devvitIt(
        "retires deleted notes on both paths through repeated comment events",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { livePosts } = rotationPorts(HARNESS_CONTEXT);
            await livePosts.saveHandover("a", { oldPostId: "t3_old", newPostId: "t3_new", endNoteId: "t1_end" });
            await livePosts.saveEnding("b", { postId: "t3_other", finalNote: "Farewell", finalNoteId: "t1_last" });
            await onCommentDelete("t1_end", HARNESS_CONTEXT);
            await onCommentDelete("t1_last", HARNESS_CONTEXT);
            await onCommentDelete("t1_last", HARNESS_CONTEXT);

            await expect(livePosts.handovers()).resolves.toStrictEqual({
                a: { oldPostId: "t3_old", newPostId: "t3_new", noteDeleted: true },
            });
            await expect(livePosts.endings()).resolves.toStrictEqual({ b: { postId: "t3_other", finalNote: "" } });
        },
    );

    devvitIt(
        "keeps the cutoff entry and prunes the preceding millisecond on an idle installation",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const history = changesPorts(HARNESS_CONTEXT);
            const boundary = Date.parse("2026-12-01T04:30:00Z");
            await redis.zAdd(
                "ChangeHistory",
                { member: "older", score: boundary - 1 },
                { member: "cutoff", score: boundary },
            );
            await history.prune(new Date("2026-12-31T04:30:00Z"));

            await expect(redis.zRange("ChangeHistory", 0, -1, { by: "rank" })).resolves.toStrictEqual([
                { member: "cutoff", score: boundary },
            ]);

            await history.prune(new Date("2026-12-31T04:30:00.001Z"));

            await expect(redis.zRange("ChangeHistory", 0, -1, { by: "rank" })).resolves.toStrictEqual([]);
        },
    );
});

describe(onPostDelete, (): void => {
    devvitIt(
        "redacts an in-flight pin whose history arrives after the deletion",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const history = changesPorts(HARNESS_CONTEXT);
            await onPostDelete({ postId: "t3_other" }, HARNESS_CONTEXT);
            await history.add({
                kind: "pin",
                at: new Date(),
                moderator: "bob",
                action: "pinned",
                post: { id: "t3_keep", title: "Keep this" },
                unpinned: { id: "t3_other", title: "Late private title" },
                fromSlot: undefined,
                toSlot: 1,
                label: undefined,
            });

            expect(describeChanges(await history.all())).toContain("[deleted post t3_other]");
            expect(JSON.stringify(await redis.zRange("ChangeHistory", 0, -1, { by: "rank" }))).not.toContain(
                "Late private title",
            );
        },
    );

    devvitIt(
        "uses the same thread name in an older pin and a one-post edit for the same ID",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const history = changesPorts(HARNESS_CONTEXT);
            await history.add(OWN_TEXT_ENTRY);
            await history.add({
                kind: "pin",
                at: new Date("2026-11-15T14:00:00Z"),
                moderator: "mod_user",
                action: "pinned",
                post: { id: "t3_other", title: "Unrelated" },
                fromSlot: undefined,
                toSlot: 1,
                label: undefined,
                unpinned: OWN_TEXT_ENTRY.post,
            });

            await onPostDelete({ postId: "t3_live" }, HARNESS_CONTEXT);

            expect(describeChanges(await history.all())).toContain(
                'pinned "Unrelated" to slot 1; Reddit unpinned regular-mt (t3_live).',
            );
        },
    );

    devvitIt(
        "recognises an older pin from its live post ID before forgetting it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const ports = rotationPorts(HARNESS_CONTEXT);
            await ports.livePosts.set("regular-mt", "t3_live");
            await ports.changeHistory.add({
                kind: "pin",
                at: new Date("2026-12-15T04:22:00Z"),
                moderator: "mod_user",
                action: "moved",
                post: { id: "t3_live", title: "Old title" },
                fromSlot: 5,
                toSlot: 4,
                label: undefined,
                unpinned: undefined,
            });

            await onPostDelete({ postId: "t3_live" }, HARNESS_CONTEXT);

            await expect(ports.livePosts.get("regular-mt")).resolves.toBeUndefined();
            expect(describeChanges(await ports.changeHistory.all())).toBe(
                "2026-12-15 04:22 UTC, u/mod_user moved regular-mt (t3_live) from slot 5 to slot 4.",
            );
        },
    );

    devvitIt(
        "keeps the thread name and ID across edits and rotations after the live post has changed",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const history = changesPorts(HARNESS_CONTEXT);
            await history.add(OWN_TEXT_ENTRY);
            await history.add({
                kind: "rotation",
                at: new Date("2026-11-16T10:00:00Z"),
                moderator: "mod_user",
                configName: "regular-mt",
                retired: OWN_TEXT_ENTRY.post,
                published: { id: "t3_next", title: "Next title" },
            });

            await onPostDelete({ postId: "t3_live" }, HARNESS_CONTEXT);
            await onPostDelete({ postId: "t3_live" }, HARNESS_CONTEXT);

            expect(describeChanges(await history.all())).toBe(
                "2026-11-15 13:00 UTC, u/mod_user set the text of regular-mt (t3_live).\n" +
                    '2026-11-16 10:00 UTC, u/mod_user rotated thread config regular-mt now: "Next title" replaced regular-mt (t3_live).',
            );

            await onPostDelete({ postId: "t3_next" }, HARNESS_CONTEXT);

            expect(describeChanges(await history.all())).toContain(
                "regular-mt (t3_next) replaced regular-mt (t3_live)",
            );
            expect(JSON.stringify(await redis.zRange("ChangeHistory", 0, -1, { by: "rank" }))).not.toMatch(
                /Next title|Regular megathread/v,
            );
        },
    );

    devvitIt(
        "removes a displaced post's title from storage while keeping the moderator action and the other post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const history = changesPorts(HARNESS_CONTEXT);
            await history.add({
                kind: "pin",
                at: new Date("2026-12-15T04:21:00Z"),
                moderator: "mod_user",
                action: "pinned",
                post: { id: "t3_current", title: "Still here" },
                fromSlot: undefined,
                toSlot: 5,
                label: "Announcement",
                unpinned: { id: "t3_other", title: "A user's post" },
            });

            await onPostDelete({ postId: "t3_other" }, HARNESS_CONTEXT);

            expect(describeChanges(await history.all())).toBe(
                '2026-12-15 04:21 UTC, u/mod_user pinned "Still here" to slot 5 (Announcement); Reddit unpinned [deleted post t3_other].',
            );
            expect(JSON.stringify(await redis.zRange("ChangeHistory", 0, -1, { by: "rank" }))).not.toContain(
                "A user's post",
            );
        },
    );
});

describe(forgetDeletedPost, (): void => {
    devvitIt(
        "forgets a deleted live post and its comment cap, keeping the others",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            await redis.hSet("StickyPostStore", { alpha: "t3_alpha", beta: "t3_beta" });
            await redis.set("CommentCap:t3_alpha", "150");
            await redis.set("CommentCap:t3_beta", "250");

            await forgetDeletedPost("t3_alpha", rotationPorts(HARNESS_CONTEXT));

            await expect(redis.hGetAll("StickyPostStore")).resolves.toStrictEqual({ beta: "t3_beta" });
            await expect(redis.get("CommentCap:t3_alpha")).resolves.toBeUndefined();
            await expect(redis.get("CommentCap:t3_beta")).resolves.toBe("250");
        },
    );

    devvitIt("ignores a deleted post that is not a live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        await redis.hSet("StickyPostStore", { beta: "t3_beta" });
        await redis.set("CommentCap:t3_other", "100");

        await forgetDeletedPost("t3_other", rotationPorts(HARNESS_CONTEXT));

        await expect(redis.hGetAll("StickyPostStore")).resolves.toStrictEqual({ beta: "t3_beta" });
        await expect(redis.get("CommentCap:t3_other")).resolves.toBe("100");
    });
});
