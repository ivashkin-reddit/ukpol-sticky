import { claimRedisLock } from "../../platform/index.js";
import type { RedisLockClient } from "../../platform/index.js";
import type { ThreadLocks } from "../ports.js";

/** Only the invocation holding a thread's current token may release its lock. */
export function redisThreadLocks(redis: RedisLockClient): ThreadLocks {
    const held = new Map<string, () => Promise<void>>();
    return {
        tryLock: async (configName: string): Promise<boolean> => {
            const release = await claimRedisLock(
                redis,
                `ThreadLock:${configName}`,
                `The lock on thread config ${configName} expired before its refresh finished, so another refresh of it may have run at the same time.`,
            );
            if (release === undefined) {
                return false;
            }
            held.set(configName, release);
            return true;
        },
        unlock: async (configName: string): Promise<void> => {
            const release = held.get(configName);
            held.delete(configName);
            await release?.();
        },
    };
}
