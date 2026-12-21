import { describe, expect, it, vi } from "vitest";
import { unlabelled } from "../../tests/support/fakeHighlights.js";
import { createFakePost } from "../../tests/support/fakePosts.js";
import type { FakePost } from "../../tests/support/fakePosts.js";
import type { FakeRotationPorts } from "../../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import { createStoredRotationPorts } from "../../tests/support/storedLivePosts.js";
import type { LivePostStore } from "../../tests/support/storedLivePosts.js";
import type { ThreadConfig } from "../configuration/index.js";
import type { ManagedComment, ManagedPost } from "./ports.js";
import { refreshThreadConfig } from "./rotation.js";

// A rotation is a run of Reddit and Redis calls that cannot be made atomic. These tests fail each step once, retry
// the refresh, and check that the retry finishes the rotation: the newest post is live, distinguished and pinned in the
// old post's slot, and the old post is unpinned, locked and given its end note.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CONFIG: ThreadConfig = {
    name: "mt",
    enabled: true,
    title: "Megathread",
    maxComments: 100,
    body: "Body",
    sticky: true,
    endNote: "Moved on",
    lockOnRefresh: true,
};
const STEP_FAILURE = new Error("Reddit is down");

interface Rotation {
    readonly fakes: FakeRotationPorts;
    readonly oldPost: FakePost;
    /** Posts published successfully, in order. */
    readonly published: FakePost[];
    readonly store: LivePostStore;
    /** Makes the first post published fail to be distinguished once. */
    readonly failFirstDistinguish: () => void;
}

/**
 * A thread config whose live post t3_old is at its comment cap and pinned in slot 2, below t3_other, over stores that
 * keep what is written to them. Its replacement is pinned first by Reddit, then moved into slot 2 by a reorder.
 */
function threadDueForRotation(): Rotation {
    const { fakes, store } = createStoredRotationPorts(
        [CONFIG],
        { [CONFIG.name]: "t3_old" },
        unlabelled("t3_other", "t3_old"),
    );
    const oldPost = createFakePost({
        body: "Body",
        createdAt: new Date("2026-04-21T09:00:00Z"),
        id: "t3_old",
        numberOfComments: 100,
    });
    const published: FakePost[] = [];
    const postsById = new Map<string, FakePost>([[oldPost.post.id, oldPost]]);
    fakes.posts.get.mockImplementation(async (postId: string): Promise<ManagedPost> => {
        const post = postsById.get(postId)?.post;
        return await (post === undefined ? Promise.reject(new Error(`no post ${postId}`)) : Promise.resolve(post));
    });
    fakes.posts.getComment.mockImplementation(async (commentId: string): Promise<ManagedComment> => {
        const comment = oldPost.comment.id === commentId ? oldPost.comment : undefined;
        return await (comment === undefined
            ? Promise.reject(new Error(`no comment ${commentId}`))
            : Promise.resolve(comment));
    });
    const publish = async (): Promise<ManagedPost> => {
        const post = createFakePost({
            body: "Body",
            createdAt: new Date(),
            id: `t3_new${String(published.length + 1)}`,
            numberOfComments: 0,
        });
        published.push(post);
        postsById.set(post.post.id, post);
        return await Promise.resolve(post.post);
    };
    fakes.posts.publish.mockImplementation(publish);
    const failFirstDistinguish = (): void => {
        fakes.posts.publish.mockImplementationOnce(async (): Promise<ManagedPost> => {
            const post = await publish();
            published[0]?.distinguish.mockRejectedValueOnce(STEP_FAILURE);
            return post;
        });
    };
    return { fakes, oldPost, published, store, failFirstDistinguish };
}

type FailingStep =
    | "distinguish"
    | "endNote"
    | "endNoteDistinguish"
    | "lock"
    | "pin"
    | "publish"
    | "recordEndNote"
    | "recordHandover"
    | "recordLivePost"
    | "reorder"
    | "unpin";

interface FaultCase {
    readonly failing: FailingStep;
    readonly publishedPosts: number;
    readonly endNotes: number;
}

const FAULT_CASES: readonly FaultCase[] = [
    { failing: "unpin", publishedPosts: 1, endNotes: 1 },
    { failing: "publish", publishedPosts: 1, endNotes: 1 },
    // Reddit has the post, but nothing recorded it: the retry publishes another. The first is left as it is.
    { failing: "recordHandover", publishedPosts: 2, endNotes: 1 },
    { failing: "recordLivePost", publishedPosts: 1, endNotes: 1 },
    { failing: "distinguish", publishedPosts: 1, endNotes: 1 },
    { failing: "pin", publishedPosts: 1, endNotes: 1 },
    // Reddit pinned the new post first, but did not move it: the retry only reorders.
    { failing: "reorder", publishedPosts: 1, endNotes: 1 },
    { failing: "endNote", publishedPosts: 1, endNotes: 1 },
    // Reddit has the end note, but its ID was not recorded: the retry adds another.
    { failing: "recordEndNote", publishedPosts: 1, endNotes: 2 },
    { failing: "endNoteDistinguish", publishedPosts: 1, endNotes: 1 },
    { failing: "lock", publishedPosts: 1, endNotes: 1 },
];

/** How many of a mock's calls succeeded. */
function fulfilled(settledResults: readonly Readonly<{ type: string }>[]): number {
    return settledResults.filter((result: Readonly<{ type: string }>): boolean => result.type === "fulfilled").length;
}

describe("a rotation retried after one of its steps fails", (): void => {
    it.for(FAULT_CASES)(
        "is finished by the retry when $failing fails",
        TEST_OPTIONS,
        async (faultCase: FaultCase): Promise<void> => {
            expect.assertions(5);

            vi.spyOn(console, "log").mockImplementation((): undefined => undefined);
            silenceConsole("error");
            const { fakes, oldPost, published, store, failFirstDistinguish } = threadDueForRotation();
            const saveHandover = fakes.livePosts.saveHandover.getMockImplementation();
            switch (faultCase.failing) {
                case "unpin":
                    fakes.highlights.unpin.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "publish":
                    fakes.posts.publish.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "recordHandover":
                    fakes.livePosts.saveHandover.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "recordLivePost":
                    fakes.livePosts.set.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "distinguish":
                    failFirstDistinguish();
                    break;
                case "pin":
                    fakes.highlights.pin.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "reorder":
                    fakes.highlights.reorder.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "endNote":
                    oldPost.addComment.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "recordEndNote":
                    // The first save records the handover; the second would record the end note's ID.
                    if (saveHandover !== undefined) {
                        fakes.livePosts.saveHandover
                            .mockImplementationOnce(saveHandover)
                            .mockRejectedValueOnce(STEP_FAILURE);
                    }

                    break;
                case "endNoteDistinguish":
                    oldPost.commentDistinguish.mockRejectedValueOnce(STEP_FAILURE);
                    break;
                case "lock":
                    oldPost.lock.mockRejectedValueOnce(STEP_FAILURE);
                    break;
            }

            await expect(refreshThreadConfig(CONFIG.name, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);

            await refreshThreadConfig(CONFIG.name, fakes.ports);

            const livePost = published.at(-1)?.post;

            expect([published.length, fulfilled(oldPost.addComment.mock.settledResults)]).toStrictEqual([
                faultCase.publishedPosts,
                faultCase.endNotes,
            ]);
            // The newest post is the live post, distinguished, and holds the old post's slot below t3_other; the old
            // post is no longer pinned.
            expect([
                store.livePostIds.get(CONFIG.name),
                livePost?.distinguishedBy,
                fakes.highlights.current(),
            ]).toStrictEqual([
                livePost?.id,
                "moderator",
                [...unlabelled("t3_other"), { postId: livePost?.id, label: "megathread" }],
            ]);
            expect([oldPost.post.locked, fulfilled(oldPost.commentDistinguish.mock.settledResults) > 0]).toStrictEqual([
                true,
                true,
            ]);
            expect([store.handovers.size, fakes.livePosts.forgetCommentCap.mock.lastCall]).toStrictEqual([
                0,
                ["t3_old"],
            ]);
        },
    );
});

describe("a rotation whose handover keeps failing", (): void => {
    it(
        "leaves the old highlight and discussion intact while the replacement cannot be distinguished",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            silenceConsole("error");
            const { fakes, oldPost, failFirstDistinguish, published } = threadDueForRotation();
            failFirstDistinguish();
            await expect(refreshThreadConfig(CONFIG.name, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);
            expect(fakes.highlights.current()).toStrictEqual(unlabelled("t3_other", "t3_old"));
            expect(oldPost.post.locked).toBe(false);
            await refreshThreadConfig(CONFIG.name, fakes.ports);
            expect(published).toHaveLength(1);
        },
    );

    it("keeps the old highlight when publication fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        silenceConsole("error");
        const { fakes, store } = threadDueForRotation();
        fakes.posts.publish.mockRejectedValueOnce(STEP_FAILURE);

        await expect(refreshThreadConfig(CONFIG.name, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);
        expect(store.livePostIds.get(CONFIG.name)).toBe("t3_old");
        expect(fakes.highlights.current()).toStrictEqual(unlabelled("t3_other", "t3_old"));
    });

    it(
        "reports each refresh as failed, and keeps the alert claimed, until the handover is finished",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            vi.spyOn(console, "log").mockImplementation((): undefined => undefined);
            silenceConsole("error");
            const { fakes } = threadDueForRotation();
            fakes.highlights.pin.mockRejectedValueOnce(STEP_FAILURE);

            await expect(refreshThreadConfig(CONFIG.name, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);

            fakes.highlights.pin.mockRejectedValueOnce(STEP_FAILURE);

            await expect(refreshThreadConfig(CONFIG.name, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);

            await refreshThreadConfig(CONFIG.name, fakes.ports);

            expect([
                fakes.refreshStatus.recordFailure.mock.calls.length,
                fakes.refreshStatus.recordSuccess.mock.calls.length,
            ]).toStrictEqual([2, 1]);
            expect(fakes.refreshStatus.recordSuccess).toHaveBeenCalledAfter(fakes.refreshStatus.recordFailure);
            expect(fakes.threadFailureAlert(CONFIG.name).release).toHaveBeenCalledAfter(
                fakes.refreshStatus.recordFailure,
            );
        },
    );
});
