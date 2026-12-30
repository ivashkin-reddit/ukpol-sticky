import { addMinutes } from "date-fns";
import type { RedisPort } from "../../platform/index.js";
import type { BackupState, BackupStateView } from "../ports.js";

// Live state in every installed subreddit, so these keys stay stable: what the backup page last received, and the lock
// that keeps two writes of it from landing out of order. A write takes seconds, far inside the lock's expiry, so a
// lock without a token is enough: a holder that outlived it would only rewrite the same list.
const BACKUP_STATE = "BackupState";
const BACKUP_LOCK = "BackupLock";
const LOCK_TTL_MINUTES = 1;

export type BackupStateRedis = RedisPort<"del" | "hDel" | "hGetAll" | "hSet" | "hSetNX" | "set">;

function readDate(value: string | undefined): Date | undefined {
    return value === undefined ? undefined : new Date(value);
}

/** The backup page's state in one Redis hash, and its lock as an expiring key. */
export function redisBackupState(redis: BackupStateRedis): BackupState {
    return {
        read: async (): Promise<BackupStateView> => {
            const stored = await redis.hGetAll(BACKUP_STATE);
            return {
                fingerprint: stored["fingerprint"],
                savedAt: readDate(stored["savedAt"]),
                failedAt: readDate(stored["failedAt"]),
            };
        },
        invalidate: async (): Promise<void> => {
            await redis.hDel(BACKUP_STATE, ["fingerprint", "savedAt"]);
        },
        recordWritten: async (listFingerprint: string, at: Date): Promise<void> => {
            // Publish the success marker last. An interruption before it leaves the page due for verification.
            await redis.hDel(BACKUP_STATE, ["failedAt"]);
            await redis.hSet(BACKUP_STATE, { fingerprint: listFingerprint, savedAt: at.toISOString() });
        },
        recordFailure: async (at: Date): Promise<void> => {
            // The first failure since the last success stays: the alert says how long the page has been behind.
            await redis.hSetNX(BACKUP_STATE, "failedAt", at.toISOString());
        },
        tryLock: async (): Promise<boolean> => {
            const now = new Date();
            const claim = await redis.set(BACKUP_LOCK, now.toISOString(), {
                nx: true,
                expiration: addMinutes(now, LOCK_TTL_MINUTES),
            });
            return claim === "OK";
        },
        unlock: async (): Promise<void> => {
            await redis.del(BACKUP_LOCK);
        },
    };
}
