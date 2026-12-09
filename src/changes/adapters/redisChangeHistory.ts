import type { RedisPort, RedisTransactionPort } from "../../platform/index.js";
import { KEPT_CHANGES, oldestKept } from "../domain/changeRules.js";
import type { Change } from "../domain/changeRules.js";
import type { ChangeHistoryStore } from "../ports.js";
import { parseChange } from "./changeRecords.js";

// Live state in every installed subreddit, so the key stays stable: a sorted set of changes, each scored by its time
// in milliseconds and stored as JSON.
const CHANGE_HISTORY = "ChangeHistory";
const LOGGED_MEMBER_LENGTH = 200;

export type ChangeHistoryRedis = RedisPort<"zAdd" | "zRange" | "zRemRangeByRank" | "zRemRangeByScore">;

/** The commands that add a change, queued on another module's transaction. */
export type ChangeHistoryTransaction = RedisTransactionPort<"zAdd" | "zRemRangeByRank" | "zRemRangeByScore">;

function readMembers(members: readonly Readonly<{ member: string }>[]): Change[] {
    return members.flatMap(({ member }: Readonly<{ member: string }>): Change[] => {
        const change = parseChange(member);
        if (change === undefined) {
            console.warn(
                `Skipped a change history entry that cannot be read: ${member.slice(0, LOGGED_MEMBER_LENGTH)}`,
            );
            return [];
        }

        return [change];
    });
}

/** `change` as a sorted set member: JSON, scored by its time in milliseconds. */
function encode(change: Change): Readonly<{ member: string; score: number }> {
    return { member: JSON.stringify({ ...change, at: change.at.toISOString() }), score: change.at.getTime() };
}

/**
 * Queues adding `change`, and trimming the history to what is kept, on another module's transaction: the change lands
 * with whatever that transaction writes, or not at all. The entry's layout stays here.
 */
export async function addChangeInTransaction(transaction: ChangeHistoryTransaction, change: Change): Promise<void> {
    await transaction.zAdd(CHANGE_HISTORY, encode(change));
    await transaction.zRemRangeByScore(CHANGE_HISTORY, 0, oldestKept(change.at).getTime() - 1);
    await transaction.zRemRangeByRank(CHANGE_HISTORY, 0, -(KEPT_CHANGES + 1));
}

/** The change history as one Redis sorted set; each add trims it to the last 50 changes within 90 days. */
export function redisChangeHistory(redis: ChangeHistoryRedis): ChangeHistoryStore {
    return {
        add: async (change: Change): Promise<void> => {
            await redis.zAdd(CHANGE_HISTORY, encode(change));
            await redis.zRemRangeByScore(CHANGE_HISTORY, 0, oldestKept(change.at).getTime() - 1);
            await redis.zRemRangeByRank(CHANGE_HISTORY, 0, -(KEPT_CHANGES + 1));
        },
        all: async (): Promise<readonly Change[]> =>
            readMembers(await redis.zRange(CHANGE_HISTORY, 0, -1, { by: "rank" })),
    };
}
