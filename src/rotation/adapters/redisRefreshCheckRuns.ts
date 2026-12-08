import type { RedisPort } from "../../platform/index.js";
import type { RefreshCheckRuns } from "../ports.js";

// Live state in every installed subreddit, so the key stays stable: a sorted set of the refresh check's runs, each its
// time as an ISO string, scored by that time in milliseconds.
const REFRESH_CHECK_RUNS = "RefreshCheckRuns";

export type RefreshCheckRunsRedis = RedisPort<"zAdd" | "zRange" | "zRemRangeByScore">;

/** The refresh check's runs as one Redis sorted set; each record drops the runs before the time it keeps from. */
export function redisRefreshCheckRuns(redis: RefreshCheckRunsRedis): RefreshCheckRuns {
    return {
        record: async (at: Date, keepSince: Date): Promise<void> => {
            await redis.zAdd(REFRESH_CHECK_RUNS, { member: at.toISOString(), score: at.getTime() });
            await redis.zRemRangeByScore(REFRESH_CHECK_RUNS, 0, keepSince.getTime() - 1);
        },
        list: async (): Promise<readonly Date[]> =>
            (await redis.zRange(REFRESH_CHECK_RUNS, 0, -1, { by: "rank" })).map(
                ({ score }: Readonly<{ score: number }>): Date => new Date(score),
            ),
    };
}
