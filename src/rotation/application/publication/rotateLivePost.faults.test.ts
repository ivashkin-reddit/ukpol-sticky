import { describe, expect, it, vi } from "vitest";
import { DUE_THREAD_NAME, STEP_FAILURE, threadDueForRotation } from "../../../../tests/support/dueRotation.js";
import { unlabelled } from "../../../../tests/support/fakeHighlights.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { refreshThreadConfig } from "../rotation.js";

// A rotation is a run of Reddit and Redis calls that cannot be made atomic. These tests fail each step once, retry
// the refresh, and check that the retry finishes the rotation: the newest post is live, distinguished and pinned in the
// old post's slot, and the old post is unpinned, locked and given its end note.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

type FailingStep =
    | "distinguish"
    | "endNoteDistinguish"
    | "lock"
    | "pin"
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
    { failing: "recordHandover", publishedPosts: 1, endNotes: 1 },
    { failing: "recordLivePost", publishedPosts: 1, endNotes: 1 },
    { failing: "distinguish", publishedPosts: 1, endNotes: 1 },
    { failing: "pin", publishedPosts: 1, endNotes: 1 },
    // Reddit pinned the new post first, but did not move it: the retry only reorders.
    { failing: "reorder", publishedPosts: 1, endNotes: 1 },
    { failing: "recordEndNote", publishedPosts: 1, endNotes: 1 },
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

            await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);

            await refreshThreadConfig(DUE_THREAD_NAME, fakes.ports);

            const livePost = published.at(-1)?.post;

            expect([published.length, fulfilled(oldPost.addComment.mock.settledResults)]).toStrictEqual([
                faultCase.publishedPosts,
                faultCase.endNotes,
            ]);
            // The newest post is the live post, distinguished, and holds the old post's slot below t3_other; the old
            // post is no longer pinned.
            expect([
                store.livePostIds.get(DUE_THREAD_NAME),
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

            await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);
            expect(fakes.highlights.current()).toStrictEqual(unlabelled("t3_other", "t3_old"));
            expect(oldPost.post.locked).toBe(false);

            await refreshThreadConfig(DUE_THREAD_NAME, fakes.ports);

            expect(published).toHaveLength(1);
        },
    );

    it("keeps all six highlights when publication fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        silenceConsole("error");
        const { fakes, store } = threadDueForRotation();
        await Promise.all(
            ["t3_a", "t3_b", "t3_c", "t3_d"].map(async (id: string): Promise<void> => {
                await fakes.highlights.pin(id, undefined);
            }),
        );
        const allSix = fakes.highlights.current();
        fakes.posts.publish.mockRejectedValueOnce(STEP_FAILURE);

        await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);
        expect(store.livePostIds.get(DUE_THREAD_NAME)).toBe("t3_old");
        expect(fakes.highlights.current()).toStrictEqual(allSix);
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

            await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);

            fakes.highlights.pin.mockRejectedValueOnce(STEP_FAILURE);

            await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);

            await refreshThreadConfig(DUE_THREAD_NAME, fakes.ports);

            expect([
                fakes.refreshStatus.recordFailure.mock.calls.length,
                fakes.refreshStatus.recordSuccess.mock.calls.length,
            ]).toStrictEqual([2, 1]);
            expect(fakes.refreshStatus.recordSuccess).toHaveBeenCalledAfter(fakes.refreshStatus.recordFailure);
            expect(fakes.threadFailureAlert(DUE_THREAD_NAME).release).toHaveBeenCalledAfter(
                fakes.refreshStatus.recordFailure,
            );
        },
    );

    it("keeps one replacement pending until a moderator frees a highlight", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        silenceConsole("log");
        silenceConsole("error");
        const { fakes, oldPost, published, store } = threadDueForRotation();
        await fakes.highlights.unpin("t3_old");
        await Promise.all(
            ["t3_a", "t3_b", "t3_c", "t3_d", "t3_e"].map(async (id: string): Promise<void> => {
                await fakes.highlights.pin(id, undefined);
            }),
        );
        const full = fakes.highlights.current();

        await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow("six highlights");
        await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow("six highlights");
        expect([
            fakes.highlights.current(),
            published.length,
            oldPost.post.locked,
            fakes.notifyModerators.mock.calls.length,
            store.handovers.size,
        ]).toStrictEqual([full, 1, false, 1, 1]);

        const moved = full
            .filter((entry): boolean => entry.postId !== "t3_c")
            .map((entry): string => entry.postId)
            .reverse();
        await fakes.highlights.unpin("t3_c");
        await fakes.highlights.reorder(moved);
        await refreshThreadConfig(DUE_THREAD_NAME, fakes.ports);

        expect([published.length, store.handovers.size, oldPost.post.locked]).toStrictEqual([1, 0, true]);
        expect(fakes.highlights.current().map((entry): string => entry.postId)).toStrictEqual([...moved, "t3_new1"]);
    });

    it.for(["post", "note"])(
        "leaves an unacknowledged %s for moderator review",
        TEST_OPTIONS,
        async (kind: string): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            silenceConsole("error");
            const { fakes, oldPost } = threadDueForRotation();
            const send = kind === "post" ? fakes.posts.publish : oldPost.addComment;
            send.mockRejectedValueOnce(STEP_FAILURE);

            await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow(STEP_FAILURE.message);
            await expect(refreshThreadConfig(DUE_THREAD_NAME, fakes.ports)).rejects.toThrow("Check Reddit");
            expect(send).toHaveBeenCalledExactlyOnceWith(
                kind === "post" ? { title: "Megathread", body: "Body" } : { text: "Moved on" },
            );
        },
    );
});
