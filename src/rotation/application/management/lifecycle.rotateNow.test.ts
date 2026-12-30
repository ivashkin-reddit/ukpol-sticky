import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import type { FakePost } from "../../../../tests/support/fakePosts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { createStoredRotationPorts } from "../../../../tests/support/storedLivePosts.js";
import type { LivePostStore } from "../../../../tests/support/storedLivePosts.js";
import type { ManagedPost } from "../../ports.js";
import { rotateThreadNow } from "./lifecycle.js";

// Rotate now: a forced rotation, under the thread's lock, of the live post the form showed.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const REQUEST = { configName: DAILY_CONFIG.name, livePostId: "t3_old", moderator: "mod_user" };

type RotateWorld = Readonly<{ fakes: FakeRotationPorts; old: FakePost; store: LivePostStore }>;

/** daily-thread running, its live post t3_old, kept in memory; publishing gives t3_new. */
function rotateWorld(): RotateWorld {
    freezeTime("2026-12-08T10:00:00Z");
    const { fakes, store } = createStoredRotationPorts([DAILY_CONFIG], { "daily-thread": "t3_old" });
    const old = createFakePost({
        id: "t3_old",
        body: DAILY_CONFIG.body,
        createdAt: new Date("2026-12-08T05:00:00Z"),
        numberOfComments: 4,
        title: "Old",
    });
    const fresh = createFakePost({
        id: "t3_new",
        body: DAILY_CONFIG.body,
        createdAt: new Date("2026-12-08T10:00:00Z"),
        numberOfComments: 0,
        title: "New",
    });
    fakes.posts.get.mockImplementation(
        async (id: string): Promise<ManagedPost> => await Promise.resolve(id === "t3_new" ? fresh.post : old.post),
    );
    fakes.posts.publish.mockResolvedValue(fresh.post);
    return { fakes, old, store };
}

describe(rotateThreadNow, (): void => {
    it("rotates the live post the form showed, and records it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const logSpy = silenceConsole("log");
        const { fakes, store } = rotateWorld();

        await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({
            kind: "rotated",
            published: { id: "t3_new", title: "New" },
        });
        expect(logSpy).toHaveBeenCalledWith(
            "Rotating thread config daily-thread: replacing live post t3_old, because u/mod_user rotated it now.",
        );
        expect(fakes.changeHistory.add).toHaveBeenCalledExactlyOnceWith({
            kind: "rotation",
            at: new Date("2026-12-08T10:00:00Z"),
            moderator: "mod_user",
            configName: "daily-thread",
            retired: { id: "t3_old", title: "Old" },
            published: { id: "t3_new", title: "New" },
        });
        expect(store.livePostIds.get("daily-thread")).toBe("t3_new");
    });

    it(
        "records the rotation as a refresh, scheduling the next from the new post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const { fakes } = rotateWorld();

            await rotateThreadNow(REQUEST, fakes.ports);

            expect(fakes.refreshStatus.recordSuccess).toHaveBeenCalledExactlyOnceWith(
                "daily-thread",
                new Date("2026-12-08T10:00:00Z"),
            );
            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(
                "daily-thread",
                new Date("2026-12-09T12:30:05Z"),
            );
        },
    );

    it(
        "rotates nothing, and reads no post, when the live post is no longer the one the form showed",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const { fakes, store } = rotateWorld();
            store.livePostIds.set("daily-thread", "t3_newer");

            await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "changed" });
            expect(fakes.posts.publish).not.toHaveBeenCalled();
            // The form's post is read from Reddit only once it is the thread's live post.
            expect(fakes.posts.get).not.toHaveBeenCalled();
        },
    );

    it(
        "rotates nothing more when the handover it finishes first retires the post the form named",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const { fakes, store } = rotateWorld();
            // A rotation published t3_new, then failed before recording it as live.
            store.handovers.set("daily-thread", { newPostId: "t3_new", oldPostId: "t3_old" });

            await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "changed" });
            expect(fakes.posts.publish).not.toHaveBeenCalled();
        },
    );

    it(
        "finishes an ending recorded before the thread was started again, then publishes the replacement",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("log");
            const { fakes, old, store } = rotateWorld();
            // Its ending was interrupted, and a moderator then started it again.
            store.endings.set("daily-thread", { postId: "t3_old", finalNote: "This thread has ended." });

            await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({
                kind: "rotated",
                published: { id: "t3_new", title: "New" },
            });
            expect(old.addComment).toHaveBeenCalledExactlyOnceWith({ text: "This thread has ended." });
            expect(store.endings.size).toBe(0);
            expect(store.livePostIds.get("daily-thread")).toBe("t3_new");
        },
    );

    it("rotates nothing while another refresh holds the thread's lock", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const { fakes } = rotateWorld();
        fakes.threadLocks.tryLock.mockResolvedValue(false);

        await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "busy" });
        expect(fakes.changeHistory.add).not.toHaveBeenCalled();
    });

    it.for<readonly [string, Partial<typeof DAILY_CONFIG>]>([
        ["a paused thread", { enabled: false }],
        ["an ended thread", { enabled: false, ended: true }],
        ["a one-off thread", { frequency: "one-off", postTime: null, ageLimit: 4 }],
    ])("refuses %s", TEST_OPTIONS, async ([, change]): Promise<void> => {
        expect.assertions(2);

        const { fakes } = rotateWorld();
        fakes.threadConfigs.mockResolvedValue([{ ...DAILY_CONFIG, ...change }]);

        await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "notRunning" });
        expect(fakes.posts.publish).not.toHaveBeenCalled();
    });

    it("says a rotation failed, after recording the failure as a refresh's", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        silenceConsole("error");
        const { fakes } = rotateWorld();
        const failure = new Error("Reddit is down");
        fakes.posts.publish.mockRejectedValue(failure);

        await expect(rotateThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "failed", error: failure });
        expect(fakes.refreshStatus.recordFailure.mock.lastCall?.[0]).toBe("daily-thread");
    });
});
