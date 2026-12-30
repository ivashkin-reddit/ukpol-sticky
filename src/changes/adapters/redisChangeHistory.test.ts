import { describe, expect, it, vi } from "vitest";
import { MOVE_ENTRY, OWN_TEXT_ENTRY, REPLACE_ENTRY, THREAD_ENTRY } from "../../../tests/support/changeFixtures.js";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import type { FakeRedis } from "../../../tests/support/fakeDevvitContext.js";
import type { Change } from "../domain/changeRules.js";
import { addChangeInTransaction, redisChangeHistory } from "./redisChangeHistory.js";
import type { ChangeHistoryTransaction } from "./redisChangeHistory.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CHANGE: Change = {
    kind: "pin",
    at: new Date("2026-11-11T22:31:00Z"),
    moderator: "mod_user",
    action: "pinned",
    post: { id: "t3_ama", title: "AMA with someone" },
    fromSlot: undefined,
    toSlot: 2,
    label: "Event",
    unpinned: { id: "t3_f", title: "Probe 6" },
};

const STORED_CHANGE = JSON.stringify({ ...CHANGE, at: "2026-11-11T22:31:00.000Z" });

function redisHolding(members: readonly string[]): FakeRedis {
    const { redis } = createFakeDevvitContext();
    redis.zRange.mockResolvedValue(
        members.map((member: string): { member: string; score: number } => ({ member, score: 0 })),
    );
    return redis;
}

describe("redisChangeHistory().add", (): void => {
    it("rechecks deletions when a marker changes during a write", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.transaction.exec.mockRejectedValueOnce(new Error("2 UNKNOWN: redis: transaction failed"));
        redis.get.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockResolvedValueOnce("");
        await redisChangeHistory(redis).add(CHANGE);

        expect(redis.watch).toHaveBeenLastCalledWith("DeletedPost:t3_ama", "DeletedPost:t3_f");
        expect(redis.transaction.zAdd.mock.lastCall?.[1]?.member).not.toContain("AMA with someone");
    });

    it(
        "adds the change scored by its time, then drops changes past 30 days and beyond the last 50",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { redis } = createFakeDevvitContext();

            await redisChangeHistory(redis).add(CHANGE);

            expect(redis.transaction.zAdd).toHaveBeenCalledExactlyOnceWith("ChangeHistory", {
                member: STORED_CHANGE,
                score: CHANGE.at.getTime(),
            });
            expect(redis.transaction.zRemRangeByScore).toHaveBeenCalledExactlyOnceWith(
                "ChangeHistory",
                0,
                new Date("2026-10-12T22:31:00Z").getTime() - 1,
            );
            expect(redis.transaction.zRemRangeByRank).toHaveBeenCalledExactlyOnceWith("ChangeHistory", 0, -51);
        },
    );
});

describe("change history expiry during a write", (): void => {
    it("leaves a writer's new deadline alone if it arrived before WATCH", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const redis = redisHolding([STORED_CHANGE]);
        redis.expireTime.mockResolvedValueOnce(-1).mockResolvedValueOnce(-2).mockResolvedValueOnce(1800000000);

        await redisChangeHistory(redis).prune(CHANGE.at);

        expect(redis.watch).toHaveBeenCalledExactlyOnceWith("ChangeHistory");
        expect(redis.transaction.unwatch).toHaveBeenCalledExactlyOnceWith();
        expect(redis.transaction.expire).not.toHaveBeenCalled();
    });

    it(
        "does not reapply a stale deadline after a concurrent add aborts EXEC",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { redis } = createFakeDevvitContext();
            redis.expireTime.mockResolvedValueOnce(-2).mockResolvedValue(-1);
            redis.zRange.mockResolvedValue([{ member: "t3_older", score: CHANGE.at.getTime() }]);
            redis.transaction.exec.mockRejectedValueOnce(new Error("2 UNKNOWN: redis: transaction failed"));

            await redisChangeHistory(redis).prune(new Date("2026-11-12T22:31:00Z"));

            expect(redis.watch).toHaveBeenCalledExactlyOnceWith("PendingDeletionIds");
            expect(redis.transaction.expire).toHaveBeenCalledExactlyOnceWith("PendingDeletionIds", 2505601);
            expect(redis.transaction.exec).toHaveBeenCalledExactlyOnceWith();
        },
    );

    it("retries the same deletion with its timer in the transaction", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { redis } = createFakeDevvitContext();
        redis.transaction.exec.mockRejectedValueOnce(new Error("2 UNKNOWN: redis: transaction failed"));

        await redisChangeHistory(redis).queueCleanup("t3_post");

        expect(redis.watch).toHaveBeenCalledTimes(2);
        expect(redis.transaction.zAdd.mock.lastCall?.[1]?.member).toBe("t3_post");
        expect(redis.transaction.expire).toHaveBeenLastCalledWith("PendingDeletionIds", 2592001);
        expect(redis.transaction.exec).toHaveBeenCalledTimes(2);
    });
});

describe("redisChangeHistory().removePostTitle", (): void => {
    it("skips a transaction for a deletion unrelated to the history", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const redis = redisHolding([STORED_CHANGE]);

        await redisChangeHistory(redis).removePostTitle("t3_unknown");

        expect(redis.watch).not.toHaveBeenCalled();
    });

    it("retries a conflicting deletion without restoring the other title", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const alreadyEdited = JSON.stringify({ ...CHANGE, unpinned: { id: "t3_f", deleted: true } });
        const redis = redisHolding([alreadyEdited]);
        const original = [{ member: STORED_CHANGE, score: 0 }];
        redis.zRange.mockResolvedValueOnce(original).mockResolvedValueOnce(original);
        redis.transaction.exec.mockRejectedValueOnce(new Error("2 UNKNOWN: redis: transaction failed"));

        await redisChangeHistory(redis).removePostTitle("t3_ama");

        const replacement = redis.transaction.zAdd.mock.lastCall?.[1]?.member;

        expect(redis.transaction.zRem).toHaveBeenLastCalledWith("ChangeHistory", [alreadyEdited]);
        expect(redis.transaction.zAdd).toHaveBeenCalledBefore(redis.transaction.zRem);
        expect(replacement).toContain("t3_ama");
        expect(replacement).not.toMatch(/AMA with someone|Probe 6/v);
    });
});

describe("redisChangeHistory().all", (): void => {
    it("reads every stored change back as it was added", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const redis = redisHolding([STORED_CHANGE]);

        await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([CHANGE]);
        expect(redis.zRange).toHaveBeenCalledExactlyOnceWith("ChangeHistory", 0, -1, { by: "rank" });
    });

    it("reads a change with no label, slots or unpinned post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const unpin: Change = {
            ...CHANGE,
            action: "unpinned",
            fromSlot: 2,
            toSlot: undefined,
            label: undefined,
            unpinned: undefined,
        };
        const redis = redisHolding([JSON.stringify({ ...unpin, at: "2026-11-11T22:31:00.000Z" })]);

        await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([unpin]);
    });

    it.for([
        "not json",
        "{}",
        "[]",
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), kind: "edit" }),
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), action: "flipped" }),
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), post: { id: "t3_ama" } }),
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), unpinned: "t3_f" }),
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), toSlot: "2" }),
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), label: 1 }),
        JSON.stringify({ ...CHANGE, at: 1 }),
        JSON.stringify({ ...CHANGE, at: CHANGE.at.toISOString(), moderator: undefined }),
    ])(
        "skips and logs the unreadable entry %s, keeping the rest",
        TEST_OPTIONS,
        async (member: string): Promise<void> => {
            expect.assertions(2);

            const warn = vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);
            const redis = redisHolding([member, STORED_CHANGE]);

            await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([CHANGE]);
            expect(warn).toHaveBeenCalledExactlyOnceWith("Skipped an unreadable change history entry.");
        },
    );
});

/** The member `add` stores for `change`. */
async function storedMember(change: Change): Promise<string> {
    const { redis } = createFakeDevvitContext();
    await redisChangeHistory(redis).add(change);
    const member = redis.zAdd.mock.lastCall?.[1]?.member ?? redis.transaction.zAdd.mock.lastCall?.[1]?.member;
    if (member === undefined) {
        throw new Error("add stored no member");
    }

    return member;
}

describe("redisChangeHistory, for thread changes, replacements, the move and own text", (): void => {
    it.for<readonly [string, Change]>([
        ["a thread change", THREAD_ENTRY],
        ["a thread change with no fields", { ...THREAD_ENTRY, action: "paused", fields: [] }],
        ["an import", REPLACE_ENTRY],
        ["a restore", { ...REPLACE_ENTRY, source: "restore", moderator: undefined, revisionId: undefined }],
        ["the move", MOVE_ENTRY],
        ["the move with no revision", { ...MOVE_ENTRY, revisionId: undefined }],
        ["own text", OWN_TEXT_ENTRY],
    ])("reads back %s as it was added", TEST_OPTIONS, async ([, change]: readonly [string, Change]): Promise<void> => {
        expect.assertions(1);

        const redis = redisHolding([await storedMember(change)]);

        await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([change]);
    });

    it.for([
        JSON.stringify({ ...THREAD_ENTRY, at: "2026-11-15T10:02:00.000Z", action: "renamed" }),
        JSON.stringify({ ...THREAD_ENTRY, at: "2026-11-15T10:02:00.000Z", fields: [{ field: 1 }] }),
        JSON.stringify({ ...THREAD_ENTRY, at: "2026-11-15T10:02:00.000Z", fields: "title" }),
        JSON.stringify({ ...REPLACE_ENTRY, at: "2026-11-15T11:00:00.000Z", source: "paste" }),
        JSON.stringify({ ...REPLACE_ENTRY, at: "2026-11-15T11:00:00.000Z", deleted: [1] }),
        JSON.stringify({ ...MOVE_ENTRY, at: "2026-11-15T12:00:00.000Z", revisionId: 9 }),
        JSON.stringify({ ...OWN_TEXT_ENTRY, at: "2026-11-15T13:00:00.000Z", lengthAfter: "1456" }),
        JSON.stringify({ ...OWN_TEXT_ENTRY, at: "2026-11-15T13:00:00.000Z", post: "t3_live" }),
    ])("skips the unreadable entry %s", TEST_OPTIONS, async (member: string): Promise<void> => {
        expect.assertions(1);

        vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);
        const redis = redisHolding([member, STORED_CHANGE]);

        await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([CHANGE]);
    });
});

describe(addChangeInTransaction, (): void => {
    it("queues the add, trims and idle expiry on the caller's transaction", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const transaction = {
            expire: vi.fn<ChangeHistoryTransaction["expire"]>(),
            zAdd: vi.fn<ChangeHistoryTransaction["zAdd"]>(),
            zRemRangeByRank: vi.fn<ChangeHistoryTransaction["zRemRangeByRank"]>(),
            zRemRangeByScore: vi.fn<ChangeHistoryTransaction["zRemRangeByScore"]>(),
        };

        await addChangeInTransaction(transaction, THREAD_ENTRY);

        expect(transaction.zAdd).toHaveBeenCalledExactlyOnceWith("ChangeHistory", {
            member: JSON.stringify({ ...THREAD_ENTRY, at: "2026-11-15T10:02:00.000Z" }),
            score: THREAD_ENTRY.at.getTime(),
        });
        expect(transaction.zRemRangeByScore).toHaveBeenCalledExactlyOnceWith(
            "ChangeHistory",
            0,
            new Date("2026-10-16T10:02:00Z").getTime() - 1,
        );
        expect(transaction.zRemRangeByRank).toHaveBeenCalledExactlyOnceWith("ChangeHistory", 0, -51);
        expect(transaction.expire).toHaveBeenCalledExactlyOnceWith("ChangeHistory", 2592001);
    });
});
