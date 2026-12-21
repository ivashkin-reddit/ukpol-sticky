import { describe, expect, it } from "vitest";
import { BUDGET, endingWorld } from "../../../../tests/support/endingWorld.js";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { endLivePost } from "./ending.js";

// An ending interrupted, then finished by the next refresh: no step it finished is repeated.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe("endLivePost after a failure", (): void => {
    it(
        "distinguishes the recorded final note again, adding no second one, after a failure",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const { fakes, live } = endingWorld();
            live.commentDistinguish.mockRejectedValueOnce(new Error("Reddit is down"));

            await expect(endLivePost(BUDGET, "because it has ended", fakes.ports)).rejects.toThrow("Reddit is down");

            const recorded = fakes.livePosts.saveEnding.mock.lastCall?.[1];
            fakes.livePosts.endings.mockResolvedValue(recorded === undefined ? {} : { budget: recorded });
            fakes.posts.getComment.mockResolvedValue(live.comment);
            await endLivePost(BUDGET, "because it has ended", fakes.ports);

            expect(live.addComment).toHaveBeenCalledExactlyOnceWith({ text: "This thread has ended." });
            expect(live.commentDistinguish.mock.calls).toStrictEqual([[true], [true]]);
        },
    );

    it("leaves a post already locked as it is, finishing again", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const { fakes } = endingWorld();
        const locked = createFakePost({
            id: "t3_live",
            body: "Budget discussion",
            createdAt: new Date("2026-12-06T10:00:00Z"),
            numberOfComments: 40,
            locked: true,
        });
        fakes.posts.get.mockResolvedValue(locked.post);
        fakes.livePosts.endings.mockResolvedValue({ budget: { postId: "t3_live", finalNote: "" } });

        await endLivePost(BUDGET, "because it has ended", fakes.ports);

        expect(locked.lock).not.toHaveBeenCalled();
    });

    it(
        "finishes the recorded ending, with its own final note, even if the thread config's changed",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const logSpy = silenceConsole("log");
            const { fakes, live } = endingWorld();
            fakes.livePosts.endings.mockResolvedValue({ budget: { postId: "t3_live", finalNote: "As recorded." } });

            await endLivePost({ ...BUDGET, finalNote: "Edited since." }, "because it has ended", fakes.ports);

            expect(live.addComment).toHaveBeenCalledExactlyOnceWith({ text: "As recorded." });
            expect(logSpy).toHaveBeenCalledWith("Finishing the ending of thread config budget's live post t3_live.");
        },
    );

    it("reuses a final note whose ending record failed", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const { fakes, live } = endingWorld();
        fakes.livePosts.endings.mockResolvedValue({ budget: { postId: "t3_live", finalNote: "Goodbye" } });
        fakes.livePosts.saveEnding.mockRejectedValueOnce(new Error("write failed"));
        fakes.posts.getComment.mockResolvedValue(live.comment);

        await expect(endLivePost(BUDGET, "ended", fakes.ports)).rejects.toThrow("write failed");

        await endLivePost(BUDGET, "ended", fakes.ports);

        expect(live.addComment).toHaveBeenCalledExactlyOnceWith({ text: "Goodbye" });
    });
});
