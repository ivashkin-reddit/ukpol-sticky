import { describe, expect, it } from "vitest";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ChangeOutcome, ThreadConfig } from "../../../configuration/index.js";
import { endThenDelete, endThreadNow } from "./lifecycle.js";

// End now and End it first: the thread stored as ended through the change path, then its live post ended in the
// request; End it first deletes the thread only once the ending is done.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ENDED: ThreadConfig = { ...DAILY_CONFIG, enabled: false, ended: true, finalNote: "Thanks." };
const REQUEST = {
    postId: "t3_live",
    configName: DAILY_CONFIG.name,
    fingerprint: fingerprint(DAILY_CONFIG),
    finalNote: "Thanks.",
    moderator: "mod_user",
};

/**
 * daily-thread, stored as ended once the change path saves, as the real change path would store it; its live post
 * t3_live, until the ending forgets it.
 */
function endWorld(): FakeRotationPorts {
    const fakes = createFakeRotationPorts([DAILY_CONFIG]);
    const live = createFakePost({
        id: "t3_live",
        body: "Body",
        createdAt: new Date("2026-12-08T05:00:00Z"),
        numberOfComments: 4,
    });
    fakes.threadConfigChanges.mockImplementation(async (): Promise<ChangeOutcome> => {
        fakes.threadConfigs.mockResolvedValue([ENDED]);
        return await Promise.resolve({ kind: "unchanged" });
    });
    fakes.livePosts.get.mockResolvedValueOnce("t3_live").mockResolvedValue(undefined);
    fakes.posts.get.mockResolvedValue(live.post);
    return fakes;
}

describe(endThreadNow, (): void => {
    it(
        "stores the thread as ended with its final note, then ends its live post in the request",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const logSpy = silenceConsole("log");
            const fakes = endWorld();

            await expect(endThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({
                kind: "ended",
                livePostEnded: true,
            });
            expect(fakes.threadConfigChanges).toHaveBeenCalledExactlyOnceWith({
                change: { kind: "end", configName: "daily-thread", finalNote: "Thanks.", endedBecause: undefined },
                expected: {
                    kind: "thread",
                    configName: "daily-thread",
                    fingerprint: REQUEST.fingerprint,
                    postId: "t3_live",
                },
                moderator: "mod_user",
                dropOwnText: false,
            });
            expect(logSpy).toHaveBeenCalledWith(
                "Ending thread config daily-thread: live post t3_live, because u/mod_user ended it now.",
            );
            expect(fakes.refreshJobs.cancelFor).toHaveBeenCalledExactlyOnceWith("daily-thread");
        },
    );

    it("says when the thread had no live post to end", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const fakes = endWorld();
        fakes.livePosts.get.mockReset().mockResolvedValue(undefined);

        await expect(endThreadNow({ ...REQUEST, postId: null }, fakes.ports)).resolves.toStrictEqual({
            kind: "ended",
            livePostEnded: false,
        });
    });

    it(
        "ends no post if the thread was started again before the ending could run",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const fakes = endWorld();
            fakes.threadConfigChanges.mockResolvedValue({ kind: "repeated" });
            fakes.threadConfigs.mockResolvedValue([DAILY_CONFIG]);

            await expect(endThreadNow(REQUEST, fakes.ports)).resolves.toMatchObject({
                kind: "unsaved",
                outcome: { kind: "conflict", current: DAILY_CONFIG },
            });
            expect(fakes.posts.get).not.toHaveBeenCalled();
        },
    );

    it("answers a change it could not save, ending nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = endWorld();
        fakes.threadConfigChanges.mockResolvedValue({ kind: "busy" });

        await expect(endThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({
            kind: "unsaved",
            outcome: { kind: "busy" },
        });
        expect(fakes.posts.get).not.toHaveBeenCalled();
    });

    it("requests a refresh to finish the ending when another holds the lock", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = endWorld();
        fakes.threadLocks.tryLock.mockResolvedValue(false);

        await expect(endThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "endingLater" });
        expect(fakes.refreshJobs.replaceFor.mock.lastCall?.[0]).toBe("daily-thread");
    });

    it("keeps the saved ending when reading it back fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = endWorld();
        const failure = new Error("Could not read stored thread configs");
        fakes.threadConfigs.mockRejectedValueOnce(failure);

        await expect(endThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({
            kind: "endingFailed",
            error: failure,
        });
        expect(fakes.posts.get).not.toHaveBeenCalled();
    });

    it("says the ending failed, after recording the failure as a refresh's", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        silenceConsole("error");
        const fakes = endWorld();
        const failure = new Error("Reddit is down");
        fakes.posts.get.mockRejectedValue(failure);

        await expect(endThreadNow(REQUEST, fakes.ports)).resolves.toStrictEqual({
            kind: "endingFailed",
            error: failure,
        });
        expect(fakes.refreshStatus.recordFailure.mock.lastCall?.[0]).toBe("daily-thread");
    });
});

describe(endThenDelete, (): void => {
    it("refuses a stale deletion even if the thread is now ended", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = endWorld();
        fakes.threadConfigs.mockResolvedValue([ENDED]);

        await expect(endThenDelete(REQUEST, fakes.ports)).resolves.toMatchObject({
            kind: "unsaved",
            outcome: { kind: "conflict", current: ENDED },
        });
        expect(fakes.threadConfigChanges).not.toHaveBeenCalled();
    });

    it("ends the thread with its stored final note, then deletes it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const fakes = endWorld();
        const stored: ThreadConfig = { ...DAILY_CONFIG, finalNote: "Thanks." };
        fakes.threadConfigs.mockResolvedValue([stored]);
        const request = {
            configName: "daily-thread",
            fingerprint: fingerprint(stored),
            postId: "t3_live",
            moderator: "mod_user",
        };

        await expect(endThenDelete(request, fakes.ports)).resolves.toStrictEqual({ kind: "deleted" });
        expect(fakes.threadConfigChanges.mock.calls[0]?.[0].change).toStrictEqual({
            kind: "end",
            configName: "daily-thread",
            finalNote: "Thanks.",
            endedBecause: undefined,
        });
        expect(fakes.threadConfigChanges.mock.lastCall?.[0]).toStrictEqual({
            change: { kind: "delete", configName: "daily-thread" },
            expected: { kind: "thread", configName: "daily-thread", fingerprint: fingerprint(ENDED), postId: null },
            moderator: "mod_user",
            dropOwnText: false,
        });
    });

    it("deletes nothing when the ending did not finish", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        silenceConsole("error");
        const fakes = endWorld();
        const failure = new Error("Reddit is down");
        fakes.posts.get.mockRejectedValue(failure);

        await expect(endThenDelete(REQUEST, fakes.ports)).resolves.toStrictEqual({
            kind: "notDeleted",
            ending: { kind: "endingFailed", error: failure },
        });
        // The last change asked for is the ending: no deletion followed it.
        expect(fakes.threadConfigChanges.mock.lastCall?.[0].change.kind).toBe("end");
    });

    it("deletes nothing when the ending could not be saved", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = endWorld();
        const conflict: ChangeOutcome = { kind: "conflict", current: undefined, lastChange: undefined };
        fakes.threadConfigChanges.mockResolvedValue(conflict);

        await expect(endThenDelete(REQUEST, fakes.ports)).resolves.toStrictEqual({
            kind: "unsaved",
            outcome: conflict,
        });
    });
});
