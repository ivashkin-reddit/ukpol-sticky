import { claimRedisLock } from "../../platform/index.js";
import type { RedisLockClient } from "../../platform/index.js";
import type { Maintenance } from "../ports.js";

/** Overlapping upgrade deliveries share an installation, including the hourly registration. */
export function redisUpgradeLock(redis: RedisLockClient): Maintenance["claimUpgrade"] {
    return async (): Promise<(() => Promise<void>) | undefined> =>
        await claimRedisLock(
            redis,
            "AppUpgradeLock",
            "The upgrade lock expired before the upgrade finished. Check the scheduled refreshes.",
        );
}
