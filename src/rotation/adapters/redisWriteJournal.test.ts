import { describe, expect, it, vi } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { redisWriteJournal, PENDING_WRITES } from "./redisWriteJournal.js";

const OPTIONS = { timeout: 1000 };
const RESULT = { kind: "post", attempt: "a", version: "1", started: 0, manual: false, result: "t3_found" } as const;

describe("attaching a post after checking Reddit", (): void => {
    it("refuses a concurrent change to any post claim without writing again", OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        const { redis } = createFakeDevvitContext();
        const available = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
        redis.transaction.exec.mockRejectedValueOnce(new Error("2 UNKNOWN: redis: transaction failed"));

        await expect(redisWriteJournal(redis).attachPost("mt", RESULT, available)).resolves.toBe(false);
        expect(redis.watch).toHaveBeenCalledExactlyOnceWith(
            PENDING_WRITES,
            "StickyPostStore",
            "PendingHandovers",
            "PendingEndings",
        );
        expect(redis.watch).toHaveBeenCalledBefore(available);
        expect(redis.transaction.hSet).toHaveBeenCalledExactlyOnceWith(PENDING_WRITES, { mt: JSON.stringify(RESULT) });
        expect(redis.hSet).not.toHaveBeenCalled();
    });

    it("stops watching when another thread has the ID", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { redis } = createFakeDevvitContext();

        await expect(
            redisWriteJournal(redis).attachPost(
                "mt",
                RESULT,
                async (): Promise<boolean> => await Promise.resolve(false),
            ),
        ).resolves.toBe(false);
        expect(redis.transaction.unwatch).toHaveBeenCalledExactlyOnceWith();
        expect(redis.transaction.multi).not.toHaveBeenCalled();
    });

    it("releases the watch and propagates an unreadable record", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { redis } = createFakeDevvitContext();
        const failure = new Error("Unreadable handover");
        const check = vi.fn<() => Promise<boolean>>().mockRejectedValue(failure);

        await expect(redisWriteJournal(redis).attachPost("mt", RESULT, check)).rejects.toBe(failure);
        expect(redis.transaction.unwatch).toHaveBeenCalledExactlyOnceWith();
        expect(redis.transaction.multi).not.toHaveBeenCalled();
    });
});
