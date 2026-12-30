import { claimRedisLock } from "../../platform/index.js";
import type { RedisLockClient } from "../../platform/index.js";
import type { HighlightLock } from "../ports.js";

/** All app jobs and pin forms in this installation edit the same ordered list. */
export function redisHighlightLock(redis: RedisLockClient): HighlightLock {
    return async (): ReturnType<HighlightLock> =>
        await claimRedisLock(
            redis,
            "HighlightLock",
            "The highlights lock expired before the pin changes finished. Check the order of the highlights.",
        );
}
