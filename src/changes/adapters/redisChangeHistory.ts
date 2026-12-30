import { addMinutes, differenceInSeconds } from "date-fns";
import { secondsInDay } from "date-fns/constants";
import { execOrConflict } from "../../platform/index.js";
import type { RedisPort, RedisTransactionPort } from "../../platform/index.js";
import { KEPT_CHANGES, KEPT_DAYS, oldestKept } from "../domain/changeRules.js";
import type { Change } from "../domain/changeRules.js";
import { recordedThreadName, referencedPostIds, withoutPostTitle } from "../domain/deletedPost.js";
import type { ChangeHistoryStore } from "../ports.js";
import { parseChange } from "./changeRecords.js";

// Live state in every installed subreddit, so the key stays stable: a sorted set of changes, each scored by its time
// in milliseconds and stored as JSON.
const CHANGE_HISTORY = "ChangeHistory";
const MAX_EDIT_ATTEMPTS = 3;
const REPAIR_KEY = "PendingDeletionIds";
const BATCH = 50;
// Redis expiry uses whole seconds. A change at exactly the 30-day cutoff is still visible.
const IDLE_SECONDS = KEPT_DAYS * secondsInDay + 1;
// Bound the lifetime of deletion IDs while covering writes already in flight.
const DELETION_MINUTES = 5;
function deletionKey(id: string): string {
    return `DeletedPost:${id}`;
}

export type HistoryEditTransaction = RedisTransactionPort<"exec" | "multi" | "unwatch" | "zAdd" | "zRem"> &
    ChangeHistoryTransaction;
export type ChangeHistoryRedis = RedisPort<
    "expireTime" | "get" | "set" | "zRem" | "zRange" | "zRemRangeByRank" | "zRemRangeByScore"
> &
    Readonly<{ watch: (key: string, ...more: readonly string[]) => Promise<HistoryEditTransaction> }>;

/** The commands that add a change, queued on another module's transaction. */
export type ChangeHistoryTransaction = RedisTransactionPort<"expire" | "zAdd" | "zRemRangeByRank" | "zRemRangeByScore">;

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
    await transaction.expire(CHANGE_HISTORY, IDLE_SECONDS);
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
    // Removing the final member would delete the key and its expiry. Add the redacted copies first.
    await transaction.zAdd(CHANGE_HISTORY, ...replacements);
    await transaction.zRem(CHANGE_HISTORY, originals);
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

async function redactRecent(redis: ChangeHistoryRedis, change: Change, ids: readonly string[]): Promise<Change> {
    const markers = await Promise.all(
        ids.map(async (id: string): Promise<string | undefined> => await redis.get(deletionKey(id))),
    );
    return ids.reduce((safe: Change, id: string, index: number): Change => {
        const marker = markers[index];
        return marker === undefined ? safe : (withoutPostTitle(safe, id, marker === "" ? undefined : marker) ?? safe);
    }, change);
}

async function tryAdd(redis: ChangeHistoryRedis, change: Change): Promise<"committed" | "conflict"> {
    const ids = referencedPostIds(change);
    const [first, ...others] = ids.map(deletionKey);
    const transaction = await redis.watch(first ?? CHANGE_HISTORY, ...others);
    const safe = await redactRecent(redis, change, ids);
    await transaction.multi();
    await addChangeInTransaction(transaction, safe);
    return await execOrConflict(transaction);
}

// Watch only this deletion's marker. Other deletions must be able to queue their IDs concurrently.
// Add and expire in the same transaction so an earlier deadline cannot drop a fresh retry between commands.
async function tryQueue(redis: ChangeHistoryRedis, id: string): Promise<"committed" | "conflict"> {
    const transaction = await redis.watch(deletionKey(id));
    await transaction.multi();
    await transaction.zAdd(REPAIR_KEY, { member: id, score: Date.now() });
    await transaction.expire(REPAIR_KEY, IDLE_SECONDS);
    return await execOrConflict(transaction);
}

async function commit(
    write: () => Promise<"committed" | "conflict">,
    action: string,
    attempts = MAX_EDIT_ATTEMPTS,
): Promise<void> {
    if ((await write()) === "committed") {
        return;
    }
    if (attempts === 1) {
        throw new Error(`Could not ${action} after concurrent edits.`);
    }
    await commit(write, action, attempts - 1);
}

// Older builds wrote persistent sets. Only backfill a missing timer, and never shorten a concurrent
// writer's deadline. A changed set gets its new timer from the writer or the next hourly check.
async function remainingSeconds(redis: ChangeHistoryRedis, key: string, now: Date): Promise<number | undefined> {
    const [latest] = await redis.zRange(key, -1, -1, { by: "rank" });
    if (latest === undefined || (await redis.expireTime(key)) !== -1) {
        return undefined;
    }
    const age = Math.max(0, differenceInSeconds(now, new Date(latest.score)));
    return Math.max(1, IDLE_SECONDS - age);
}

async function expireOlderSet(redis: ChangeHistoryRedis, key: string, now: Date): Promise<void> {
    if ((await redis.expireTime(key)) !== -1) {
        return;
    }
    const transaction = await redis.watch(key);
    const seconds = await remainingSeconds(redis, key, now);
    if (seconds === undefined) {
        await transaction.unwatch();
        return;
    }

    await transaction.multi();
    await transaction.expire(key, seconds);
    await execOrConflict(transaction);
}

/** The change history as one Redis sorted set; each add trims it to the last 50 changes within 30 days. */
export function redisChangeHistory(redis: ChangeHistoryRedis): ChangeHistoryStore {
    return {
        prune: async (now: Date): Promise<void> => {
            const cutoff = oldestKept(now).getTime() - 1;
            await redis.zRemRangeByScore(CHANGE_HISTORY, 0, cutoff);
            await redis.zRemRangeByRank(CHANGE_HISTORY, 0, -(KEPT_CHANGES + 1));
            await redis.zRemRangeByScore(REPAIR_KEY, 0, cutoff);
            await Promise.all([expireOlderSet(redis, CHANGE_HISTORY, now), expireOlderSet(redis, REPAIR_KEY, now)]);
        },
        queueCleanup: async (id: string): Promise<void> => {
            await commit(
                async (): Promise<"committed" | "conflict"> => await tryQueue(redis, id),
                `queue deletion cleanup for ${id}`,
            );
        },
        pendingCleanup: async (): Promise<readonly string[]> =>
            (await redis.zRange(REPAIR_KEY, 0, BATCH - 1, { by: "rank" })).map(({ member }: Member): string => member),
        cleaned: async (id: string): Promise<void> => {
            await redis.zRem(REPAIR_KEY, [id]);
        },
        add: async (change: Change): Promise<void> => {
            await commit(
                async (): Promise<"committed" | "conflict"> => await tryAdd(redis, change),
                "save change history",
            );
        },
        all: async (): Promise<readonly Change[]> =>
            readMembers(await redis.zRange(CHANGE_HISTORY, 0, -1, { by: "rank" })),
        removePostTitle: async (postId: string, configName?: string): Promise<void> => {
            await redis.set(deletionKey(postId), configName ?? "", {
                expiration: addMinutes(new Date(), DELETION_MINUTES),
            });
            // Most subreddit deletions concern no recorded post. Only a possible match needs a fresh read under WATCH.
            const members = await redis.zRange(CHANGE_HISTORY, 0, -1, { by: "rank" });
            if (members.some(({ member }: Member): boolean => member.includes(postId))) {
                await removePostTitle(redis, { id: postId, configName });
            }
        },
    };
}
