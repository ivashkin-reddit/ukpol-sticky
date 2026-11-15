import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../tests/support/fakeClock.js";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { redisBackupState } from "./redisBackupState.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SAVED_AT = new Date("2026-11-15T10:02:00Z");

describe(redisBackupState, (): void => {
    it(
        "records a write in the BackupState hash, and clears an earlier failure",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { redis } = createFakeDevvitContext();

            await redisBackupState(redis).recordWritten("abc123", SAVED_AT);

            expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("BackupState", {
                fingerprint: "abc123",
                savedAt: "2026-11-15T10:02:00.000Z",
            });
            expect(redis.hDel).toHaveBeenCalledExactlyOnceWith("BackupState", ["failedAt"]);
        },
    );

    it("records a failure, keeping the first since the last success", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await redisBackupState(redis).recordFailure(SAVED_AT);

        expect(redis.hSetNX).toHaveBeenCalledExactlyOnceWith("BackupState", "failedAt", "2026-11-15T10:02:00.000Z");
    });

    it("reads back what was recorded, and nothing when nothing was", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.hGetAll
            .mockResolvedValueOnce({
                fingerprint: "abc123",
                savedAt: "2026-11-15T10:02:00.000Z",
                failedAt: "2026-11-15T11:00:00.000Z",
            })
            .mockResolvedValueOnce({});
        const state = redisBackupState(redis);

        await expect(state.read()).resolves.toStrictEqual({
            fingerprint: "abc123",
            savedAt: SAVED_AT,
            failedAt: new Date("2026-11-15T11:00:00Z"),
        });
        await expect(state.read()).resolves.toStrictEqual({
            fingerprint: undefined,
            savedAt: undefined,
            failedAt: undefined,
        });
    });

    it("takes the lock with an NX write expiring in a minute", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime("2026-11-15T10:02:00Z");
        const { redis } = createFakeDevvitContext();

        await expect(redisBackupState(redis).tryLock()).resolves.toBe(true);
        expect(redis.set).toHaveBeenCalledExactlyOnceWith("BackupLock", "2026-11-15T10:02:00.000Z", {
            nx: true,
            expiration: new Date("2026-11-15T10:03:00Z"),
        });
    });

    it("does not take a lock another holds", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.set.mockResolvedValue("");

        await expect(redisBackupState(redis).tryLock()).resolves.toBe(false);
    });

    it("releases the lock", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await redisBackupState(redis).unlock();

        expect(redis.del).toHaveBeenCalledExactlyOnceWith("BackupLock");
    });
});
