import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../tests/support/fakeClock.js";
import { unlabelled } from "../../../tests/support/fakeHighlights.js";
import { findingPostsById } from "../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../tests/support/fakeRotationPorts.js";
import {
    DISABLED_CONFIG,
    fullPost,
    LOOSE_CONFIG,
    newPost,
    STICKY_CONFIG,
} from "../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import { UnreadableConfigError } from "../../configuration/index.js";
import type { ThreadConfig } from "../../configuration/index.js";
import { refreshThreadConfig } from "./rotation.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(refreshThreadConfig, (): void => {
    it(
        "publishes a live post for a thread config without one, pinned as it asks",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const fakes = createFakeRotationPorts([STICKY_CONFIG]);
            const stickyPost = newPost("t3_sticky");
            fakes.posts.publish.mockResolvedValue(stickyPost.post);
            fakes.posts.get.mockImplementation(findingPostsById([stickyPost.post]));

            await refreshThreadConfig("sticky-thread", fakes.ports);

            expect(fakes.posts.publish).toHaveBeenCalledExactlyOnceWith({
                title: "Sticky thread",
                body: "Sticky body",
            });
            expect(fakes.highlights.current()).toStrictEqual([{ postId: "t3_sticky", label: "megathread" }]);
        },
    );

    it("rotates a live post that has reached its comment cap", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const fakes = createFakeRotationPorts([STICKY_CONFIG], {}, unlabelled("t3_full"));
        fakes.livePosts.get.mockResolvedValue("t3_full");
        const next = newPost("t3_next").post;
        fakes.posts.get.mockImplementation(findingPostsById([fullPost("t3_full", 100).post, next]));
        fakes.posts.publish.mockResolvedValue(next);

        await refreshThreadConfig("sticky-thread", fakes.ports);

        expect(fakes.highlights.current()).toStrictEqual([{ postId: "t3_next", label: "megathread" }]);
        expect(fakes.posts.publish).toHaveBeenCalledExactlyOnceWith({ title: "Sticky thread", body: "Sticky body" });
        expect(fakes.livePosts.set).toHaveBeenCalledExactlyOnceWith("sticky-thread", "t3_next");
    });

    it(
        "brings the body of a live post that is not due up to date and renews its comment cap",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const fakes = createFakeRotationPorts([{ ...STICKY_CONFIG, body: "New body" }]);
            fakes.livePosts.get.mockResolvedValue("t3_live");
            const live = fullPost("t3_live", 10);
            fakes.posts.get.mockResolvedValue(live.post);

            await refreshThreadConfig("sticky-thread", fakes.ports);

            expect(live.edit).toHaveBeenCalledExactlyOnceWith({ text: "New body" });
            expect(fakes.livePosts.storeCommentCap).toHaveBeenCalledExactlyOnceWith("t3_live", 100);
            expect(fakes.posts.publish).not.toHaveBeenCalled();
        },
    );

    it("keeps no comment cap for a live post whose thread has none", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        // A day into its 48 hours: the live post is brought up to date, not ended.
        freezeTime("2026-04-22T09:00:00Z");
        silenceConsole("log");
        const oneOff: ThreadConfig = { ...STICKY_CONFIG, frequency: "one-off", ageLimit: 48, maxComments: null };
        const fakes = createFakeRotationPorts([oneOff]);
        fakes.livePosts.get.mockResolvedValue("t3_live");
        fakes.posts.get.mockResolvedValue(fullPost("t3_live", 10).post);

        await refreshThreadConfig("sticky-thread", fakes.ports);

        expect(fakes.livePosts.forgetCommentCap).toHaveBeenCalledExactlyOnceWith("t3_live");
        expect(fakes.livePosts.storeCommentCap).not.toHaveBeenCalled();
    });

    it("leaves a live post's own text, and still renews its comment cap", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        freezeTime("2026-04-21T10:00:00Z");
        const logSpy = silenceConsole("log");
        const fakes = createFakeRotationPorts([{ ...STICKY_CONFIG, body: "New body" }]);
        fakes.livePosts.get.mockResolvedValue("t3_live");
        await fakes.livePosts.setOwnText("t3_live", {
            configName: "sticky-thread",
            moderator: "mod_user",
            at: new Date("2026-04-21T09:00:00Z"),
        });
        const live = fullPost("t3_live", 10);
        fakes.posts.get.mockResolvedValue(live.post);

        await refreshThreadConfig("sticky-thread", fakes.ports);

        expect(live.edit).not.toHaveBeenCalled();
        expect(fakes.livePosts.storeCommentCap).toHaveBeenCalledExactlyOnceWith("t3_live", 100);
        expect(logSpy).toHaveBeenCalledWith(
            "Live post t3_live of thread config sticky-thread keeps the own text u/mod_user set.",
        );
        expect(logSpy).toHaveBeenCalledWith("Refresh of thread config sticky-thread finished: unchanged.");
    });

    it("logs what the refresh did", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const logSpy = silenceConsole("log");
        const fakes = createFakeRotationPorts([LOOSE_CONFIG]);
        fakes.livePosts.get.mockResolvedValue("t3_loose");
        fakes.posts.get.mockResolvedValue({ ...fullPost("t3_loose", 5).post, body: "Loose body" });

        await refreshThreadConfig("loose-thread", fakes.ports);

        expect(logSpy).toHaveBeenCalledWith("Refresh of thread config loose-thread finished: unchanged.");
    });

    it(
        "neither refreshes nor forgets a paused thread config: its pending refresh is cancelled and none is recorded",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const logSpy = silenceConsole("log");
            const fakes = createFakeRotationPorts([DISABLED_CONFIG]);
            fakes.livePosts.all.mockResolvedValue({ "disabled-thread": "t3_paused" });

            await refreshThreadConfig("disabled-thread", fakes.ports);

            expect(fakes.refreshJobs.cancelFor).toHaveBeenCalledExactlyOnceWith("disabled-thread");
            expect(fakes.refreshStatus.recordNextRefresh).toHaveBeenCalledExactlyOnceWith("disabled-thread", undefined);
            expect(fakes.livePosts.forget).not.toHaveBeenCalled();
            expect(fakes.posts.publish).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "Thread config disabled-thread is paused, so no refresh of it is scheduled.",
            );
        },
    );

    it("forgets a deleted thread config holding its lock", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const logSpy = silenceConsole("log");
        const fakes = createFakeRotationPorts([]);
        fakes.livePosts.all.mockResolvedValue({ gone: "t3_gone" });

        await refreshThreadConfig("gone", fakes.ports);

        expect(fakes.threadLocks.tryLock).toHaveBeenCalledExactlyOnceWith("gone");
        expect(fakes.livePosts.forget).toHaveBeenCalledExactlyOnceWith(["gone"], ["t3_gone"]);
        expect(fakes.threadLocks.unlock).toHaveBeenCalledExactlyOnceWith("gone");
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "Forgot deleted thread config gone; its live post t3_gone stays as it is.",
        );
    });

    it("fails, touching nothing, when the thread configs cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const fakes = createFakeRotationPorts();
        const unreadable = new UnreadableConfigError("the stored thread configs cannot be read");
        fakes.threadConfigs.mockRejectedValue(unreadable);

        await expect(refreshThreadConfig("sticky-thread", fakes.ports)).rejects.toThrow(unreadable);
        expect(fakes.livePosts.forget).not.toHaveBeenCalled();
        // Configuration alerts moderators to unreadable thread configs itself.
        expect(fakes.notifyModerators).not.toHaveBeenCalled();
    });

    it(
        "leaves recording and scheduling to the invocation already refreshing the thread config",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const fakes = createFakeRotationPorts([STICKY_CONFIG]);
            fakes.threadLocks.tryLock.mockResolvedValue(false);

            await refreshThreadConfig("sticky-thread", fakes.ports);

            expect(fakes.appliedThreadConfigs.record).not.toHaveBeenCalled();
            expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
            expect(fakes.refreshStatus.recordSuccess).not.toHaveBeenCalled();
        },
    );
});
