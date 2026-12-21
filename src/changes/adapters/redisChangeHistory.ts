import { execOrConflict } from "../../platform/index.js";
import type { RedisPort, RedisTransactionPort } from "../../platform/index.js";
import { KEPT_CHANGES, oldestKept } from "../domain/changeRules.js";
import type { Change } from "../domain/changeRules.js";
import { recordedThreadName, withoutPostTitle } from "../domain/deletedPost.js";
import type { ChangeHistoryStore } from "../ports.js";
import { parseChange } from "./changeRecords.js";

// Live state in every installed subreddit, so the key stays stable: a sorted set of changes, each scored by its time
// in milliseconds and stored as JSON.
const CHANGE_HISTORY = "ChangeHistory";
const MAX_EDIT_ATTEMPTS = 3;
const REPAIR_KEY = "PendingDeletionIds";
const BATCH = 50;

export type HistoryEditTransaction = RedisTransactionPort<"exec" | "multi" | "unwatch" | "zAdd" | "zRem">;
export type ChangeHistoryRedis = RedisPort<"zRem" | "zAdd" | "zRange" | "zRemRangeByRank" | "zRemRangeByScore"> &
    Readonly<{ watch: (key: string) => Promise<HistoryEditTransaction> }>;

/** The commands that add a change, queued on another module's transaction. */
export type ChangeHistoryTransaction = RedisTransactionPort<"zAdd" | "zRemRangeByRank" | "zRemRangeByScore">;

function readMembers(members: readonly Readonly<{ member: string }>[]): Change[] {
    return members.flatMap(({ member }: Readonly<{ member: string }>): Change[] => {
        const change = parseChange(member);
        if (change === undefined) {
            console.warn("Skipped an unreadable change history entry.");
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

type Member = Readonly<{ member: string; score: number }>;
type StoredChange = Member & Readonly<{ change: Change }>;

function matchingEntries(members: readonly Member[], postId: string): StoredChange[] {
    return members.flatMap(({ member, score }: Member): StoredChange[] => {
        const change = member.includes(postId) ? parseChange(member) : undefined;
        return change === undefined ? [] : [{ member, score, change }];
    });
}

function findThreadName(entries: readonly StoredChange[], postId: string): string | undefined {
    for (const { change } of entries) {
        const name = recordedThreadName(change, postId);
        if (name !== undefined) {
            return name;
        }
    }
    return undefined;
}

function titleEdits(
    members: readonly Member[],
    postId: string,
    configName?: string,
): Readonly<{ originals: string[]; replacements: Member[] }> {
    const originals: string[] = [];
    const replacements: Member[] = [];
    const entries = matchingEntries(members, postId);
    const name = configName ?? findThreadName(entries, postId);
    for (const { member, score, change } of entries) {
        const updated = withoutPostTitle(change, postId, name);
        if (updated !== undefined) {
            originals.push(member);
            replacements.push({ member: JSON.stringify(updated), score });
        }
    }

    return { originals, replacements };
}

/** Swap just the affected members atomically, preserving their original scores. */
async function editHistory(
    redis: ChangeHistoryRedis,
    postId: string,
    configName?: string,
): Promise<"committed" | "conflict"> {
    const transaction = await redis.watch(CHANGE_HISTORY);
    const members = await redis.zRange(CHANGE_HISTORY, 0, -1, { by: "rank" });
    const { originals, replacements } = titleEdits(members, postId, configName);
    if (originals.length === 0) {
        await transaction.unwatch();
        return "committed";
    }

    await transaction.multi();
    await transaction.zRem(CHANGE_HISTORY, originals);
    await transaction.zAdd(CHANGE_HISTORY, ...replacements);
    return await execOrConflict(transaction);
}

/** Re-read after a concurrent edit so removing one title cannot restore another. */
async function removePostTitle(
    redis: ChangeHistoryRedis,
    post: Readonly<{ id: string; configName: string | undefined }>,
    attempts = MAX_EDIT_ATTEMPTS,
): Promise<void> {
    if ((await editHistory(redis, post.id, post.configName)) === "committed") {
        return;
    }
    if (attempts === 1) {
        throw new Error(`Could not remove the title of post ${post.id} from change history after concurrent edits.`);
    }
    await removePostTitle(redis, post, attempts - 1);
}

/** The change history as one Redis sorted set; each add trims it to the last 50 changes within 30 days. */
export function redisChangeHistory(redis: ChangeHistoryRedis): ChangeHistoryStore {
    return {
        prune: async (now: Date): Promise<void> => {
            const cutoff = oldestKept(now).getTime() - 1;
            await redis.zRemRangeByScore(CHANGE_HISTORY, 0, cutoff);
            await redis.zRemRangeByRank(CHANGE_HISTORY, 0, -(KEPT_CHANGES + 1));
            await redis.zRemRangeByScore(REPAIR_KEY, 0, cutoff);
        },
        queueCleanup: async (id: string): Promise<void> => {
            await redis.zAdd(REPAIR_KEY, { member: id, score: Date.now() });
        },
        pendingCleanup: async (): Promise<readonly string[]> =>
            (await redis.zRange(REPAIR_KEY, 0, BATCH - 1, { by: "rank" })).map(({ member }: Member): string => member),
        cleaned: async (id: string): Promise<void> => {
            await redis.zRem(REPAIR_KEY, [id]);
        },
        add: async (change: Change): Promise<void> => {
            await redis.zAdd(CHANGE_HISTORY, encode(change));
            await redis.zRemRangeByScore(CHANGE_HISTORY, 0, oldestKept(change.at).getTime() - 1);
            await redis.zRemRangeByRank(CHANGE_HISTORY, 0, -(KEPT_CHANGES + 1));
        },
        all: async (): Promise<readonly Change[]> =>
            readMembers(await redis.zRange(CHANGE_HISTORY, 0, -1, { by: "rank" })),
        removePostTitle: async (postId: string, configName?: string): Promise<void> => {
            // Most subreddit deletions concern no recorded post. Only a possible match needs a fresh read under WATCH.
            const members = await redis.zRange(CHANGE_HISTORY, 0, -1, { by: "rank" });
            if (members.some(({ member }: Member): boolean => member.includes(postId))) {
                await removePostTitle(redis, { id: postId, configName });
            }
        },
    };
}
