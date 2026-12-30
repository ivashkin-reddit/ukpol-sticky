import { describe, expect, it } from "vitest";
import { BUDGET, endingWorld } from "../../../../tests/support/endingWorld.js";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { refreshThreadConfig } from "../rotation.js";
import { forgetThreadConfigs } from "./forgetThreadConfigs.js";
import { refreshUnlocked } from "./threadRefresh.js";

// An ending recorded and then interrupted is always finished, whatever has happened to its thread since: started
// again, paused by an import, or deleted. Otherwise the half-ended post would be kept as the live post, or left with no
// thread to finish it, and the stale record would later end whichever post was live by then.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const RECORDED = { budget: { postId: "t3_live", finalNote: "This thread has ended." } };
/** budget started again before its ending finished: running, with `ended` no longer true. */
const STARTED_AGAIN: ThreadConfig = { ...BUDGET, enabled: true, ended: null };
/** budget paused, by an import, before its ending finished. */
const PAUSED: ThreadConfig = { ...BUDGET, enabled: false, ended: null };

describe("an unfinished ending of a thread no longer ended", (): void => {
    it(
        "is finished by the refresh of a thread started again, which then publishes a new live post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            const { fakes, live } = endingWorld();
            fakes.threadConfigs.mockResolvedValue([STARTED_AGAIN]);
            fakes.livePosts.endings.mockResolvedValue(RECORDED);
            fakes.livePosts.get.mockResolvedValue(undefined);
            const replacement = createFakePost({
                id: "t3_new",
                body: "Budget discussion",
                createdAt: new Date("2026-12-08T10:00:00Z"),
                numberOfComments: 0,
            });
            fakes.posts.publish.mockResolvedValue(replacement.post);

            await expect(refreshUnlocked(STARTED_AGAIN, fakes.ports)).resolves.toBe("published");
            expect(live.lock).toHaveBeenCalledExactlyOnceWith();
            expect(fakes.livePosts.forget).toHaveBeenCalledWith(["budget"], ["t3_live"]);
            expect(fakes.livePosts.forget).toHaveBeenCalledBefore(fakes.posts.publish);
        },
    );

    it(
        "is finished by the refresh of a paused thread, which then stops refreshing it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const { fakes, live } = endingWorld();
            fakes.threadConfigs.mockResolvedValue([PAUSED]);
            fakes.livePosts.endings.mockResolvedValue(RECORDED);
            fakes.livePosts.forget.mockImplementation(async (): Promise<void> => {
                fakes.livePosts.endings.mockResolvedValue({});
                await Promise.resolve();
            });

            await refreshThreadConfig("budget", fakes.ports);

            expect(live.lock).toHaveBeenCalledExactlyOnceWith();
            expect(fakes.posts.publish).not.toHaveBeenCalled();
            expect(fakes.refreshJobs.cancelFor).toHaveBeenCalledWith("budget");
        },
    );

    it("retries a paused thread's recorded ending after a failure", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        freezeTime("2026-12-08T10:00:00Z");
        silenceConsole("log");
        silenceConsole("error");
        const { fakes, live } = endingWorld();
        fakes.threadConfigs.mockResolvedValue([PAUSED]);
        fakes.livePosts.endings.mockResolvedValue(RECORDED);
        live.lock.mockRejectedValue(new Error("Reddit is down"));

        await expect(refreshThreadConfig("budget", fakes.ports)).rejects.toThrow("Reddit is down");
        expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(
            "budget",
            new Date("2026-12-08T10:15:05Z"),
        );
        expect(fakes.posts.publish).not.toHaveBeenCalled();
    });

    it(
        "leaves a paused thread with no recorded ending alone, refreshing nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const { fakes, live } = endingWorld();
            fakes.threadConfigs.mockResolvedValue([PAUSED]);

            await refreshThreadConfig("budget", fakes.ports);

            expect(live.lock).not.toHaveBeenCalled();
            expect(fakes.threadLocks.tryLock).not.toHaveBeenCalled();
        },
    );

    it("is finished before a deleted thread is forgotten", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const { fakes, live } = endingWorld();
        fakes.livePosts.endings.mockResolvedValue(RECORDED);
        fakes.livePosts.all.mockResolvedValue({ budget: "t3_live" });

        await expect(forgetThreadConfigs(["budget"], fakes.ports)).resolves.toStrictEqual(["budget"]);
        expect(live.lock).toHaveBeenCalledExactlyOnceWith();
        expect(live.lock).toHaveBeenCalledBefore(fakes.appliedThreadConfigs.forget);
    });

    it(
        "keeps a deleted thread's records when its ending cannot be finished, for the next check",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const { fakes, live } = endingWorld();
            fakes.livePosts.endings.mockResolvedValue(RECORDED);
            live.lock.mockRejectedValue(new Error("Reddit is down"));

            await expect(forgetThreadConfigs(["budget"], fakes.ports)).rejects.toThrow("Reddit is down");
            expect(fakes.appliedThreadConfigs.forget).not.toHaveBeenCalled();
            expect(fakes.threadLocks.unlock).toHaveBeenCalledWith("budget");
        },
    );
});
