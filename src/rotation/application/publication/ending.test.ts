import { describe, expect, it } from "vitest";
import { BUDGET, endingWorld } from "../../../../tests/support/endingWorld.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { endLivePost } from "./ending.js";

// An ending: the final note added and pinned, the post unpinned and locked, and the thread config's live post
// forgotten, each step recorded or checked first.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(endLivePost, (): void => {
    it(
        "records the ending, then adds and pins the final note, unpins and locks the post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const logSpy = silenceConsole("log");
            const { fakes, live } = endingWorld();

            await expect(endLivePost(BUDGET, "because u/mod_user ended it now", fakes.ports)).resolves.toBe("ended");
            expect(fakes.livePosts.saveEnding.mock.calls).toStrictEqual([
                ["budget", { postId: "t3_live", finalNote: "This thread has ended." }],
                ["budget", { postId: "t3_live", finalNote: "This thread has ended.", finalNoteId: live.comment.id }],
            ]);
            expect(live.commentDistinguish).toHaveBeenCalledExactlyOnceWith(true);
            expect(live.lock).toHaveBeenCalledExactlyOnceWith();
            expect(logSpy.mock.calls).toStrictEqual([
                ["Ending thread config budget: live post t3_live, because u/mod_user ended it now."],
                [
                    `Ended live post t3_live of thread config budget: final note ${live.comment.id}, unpinned from slot 2, locked.`,
                ],
            ]);
        },
    );

    it(
        "forgets the live post, its comment cap, its own text and the ending, last",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const { fakes } = endingWorld();

            await endLivePost(BUDGET, "because it has ended", fakes.ports);

            expect(fakes.livePosts.forget).toHaveBeenCalledExactlyOnceWith(["budget"], ["t3_live"]);
            expect(fakes.highlights.unpin).toHaveBeenCalledExactlyOnceWith("t3_live");
        },
    );

    it(
        "keeps a live post published since the ending was recorded, forgetting only the ended post's records",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            silenceConsole("log");
            const warnSpy = silenceConsole("warn");
            const { fakes } = endingWorld();
            fakes.livePosts.endings.mockResolvedValue({
                budget: { postId: "t3_live", finalNote: "This thread has ended." },
            });
            fakes.livePosts.get.mockResolvedValue("t3_newer");

            await endLivePost(BUDGET, "because it has ended", fakes.ports);

            expect(fakes.livePosts.forget).not.toHaveBeenCalled();
            expect(fakes.livePosts.forgetEnding).toHaveBeenCalledExactlyOnceWith("budget");
            expect(fakes.livePosts.forgetOwnText).toHaveBeenCalledExactlyOnceWith("t3_live");
            expect(fakes.livePosts.forgetCommentCap).toHaveBeenCalledExactlyOnceWith("t3_live");
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "Thread config budget's live post is now t3_newer, not the ended post t3_live, so it is kept.",
            );
        },
    );

    it("adds no comment without a final note, and still unpins and locks", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const { fakes, live } = endingWorld();

        await endLivePost({ ...BUDGET, finalNote: null }, "because it has ended", fakes.ports);

        expect(live.addComment).not.toHaveBeenCalled();
        expect(live.lock).toHaveBeenCalledExactlyOnceWith();
    });

    it("says nothing of a slot when the post was not pinned", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const logSpy = silenceConsole("log");
        const { fakes, live } = endingWorld();
        fakes.highlights.list.mockResolvedValue([]);

        await endLivePost({ ...BUDGET, finalNote: null }, "because it has ended", fakes.ports);

        expect(logSpy).toHaveBeenLastCalledWith(`Ended live post ${live.post.id} of thread config budget: locked.`);
    });

    it("has nothing to end without a live post or an unfinished ending", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { fakes } = endingWorld();
        fakes.livePosts.get.mockResolvedValue(undefined);

        await expect(endLivePost(BUDGET, "because it has ended", fakes.ports)).resolves.toBe("nothing");
        expect(fakes.livePosts.saveEnding).not.toHaveBeenCalled();
    });
});
