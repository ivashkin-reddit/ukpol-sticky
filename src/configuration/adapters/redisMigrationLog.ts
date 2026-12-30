import type { RedisPort } from "../../platform/index.js";
import type { MigrationLog } from "../ports.js";

// Live state in every installed subreddit, so the key stays stable: migration ID -> when it finished. Devvit's Redis
// has no sets, so a hash keeps them.
const APPLIED_MIGRATIONS = "AppliedMigrations";

export type MigrationLogRedis = RedisPort<"hGetAll" | "hSet">;

/** The migrations run in this installation, in the subreddit's Redis. */
export function redisMigrationLog(redis: MigrationLogRedis): MigrationLog {
    return {
        applied: async (): Promise<ReadonlySet<string>> =>
            new Set(Object.keys(await redis.hGetAll(APPLIED_MIGRATIONS))),
        record: async (id: string, at: Date): Promise<void> => {
            await redis.hSet(APPLIED_MIGRATIONS, { [id]: at.toISOString() });
        },
    };
}
