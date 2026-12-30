import type { RedisClient, SchedulerClient, TxClientLike } from "@devvit/web/server";
import { addMinutes } from "date-fns";

// The parts of Devvit Web's clients and request context that adapters use. Each adapter declares only what it calls;
// Devvit's clients satisfy these types, and tests supply exact typed fakes for them.

export type RedisPort<Method extends keyof RedisClient> = Readonly<Pick<RedisClient, Method>>;

/** The parts of a Redis transaction an adapter queues commands on; Devvit's transaction client satisfies it. */
export type RedisTransactionPort<Method extends keyof TxClientLike> = Readonly<Pick<TxClientLike, Method>>;

export type SchedulerPort<Method extends keyof SchedulerClient> = Readonly<Pick<SchedulerClient, Method>>;

/** The subreddit the request is for, as Devvit Web's request context names it. */
export type SubredditNamePort = Readonly<{ subredditName: string }>;

// WORKAROUND: a transaction that failed because its watched key changed is told apart by its error message
//   cause: Devvit's Redis reports EXEC after a watched key changed as a generic gRPC error,
//     "2 UNKNOWN: redis: transaction failed" (probed on r/ukpol_megabot_dev, 2026-11-15), with no typed error and no
//     null result.
//   blocked: the error is raised inside Devvit's Redis plugin; this repo cannot give it a type.
//   fix: test for Devvit's typed abort, or exec()'s null result, once @devvit/redis provides one.
//   until: @devvit/redis types exec()'s outcome on an aborted transaction.
const TRANSACTION_FAILED = "transaction failed";

/** Runs the queued commands; "conflict", writing nothing, when a watched key changed since it was read. */
export async function execOrConflict(transaction: RedisTransactionPort<"exec">): Promise<"committed" | "conflict"> {
    try {
        await transaction.exec();
        return "committed";
    } catch (error: unknown) {
        if (error instanceof Error && error.message.includes(TRANSACTION_FAILED)) {
            return "conflict";
        }

        throw error;
    }
}

// Both kinds of lock expire if an invocation dies.
const LOCK_TTL_MINUTES = 2;

// A token's random part: Math.random() in base 36 (digits and lowercase letters), without its leading "0.".
const TOKEN_RADIX = 36;
const FRACTION_START = "0.".length;

/** The parts of a Redis transaction that releasing a lock uses; Devvit's transaction client satisfies it. */
export interface LockReleaseTransaction {
    readonly multi: () => Promise<void>;
    readonly del: (key: string) => Promise<unknown>;
    readonly exec: () => Promise<unknown>;
    readonly unwatch: () => Promise<unknown>;
}

export type RedisLockClient = RedisPort<"get" | "set"> &
    Readonly<{ watch: (key: string) => Promise<LockReleaseTransaction> }>;

/** Unique to one claim: the time it was taken, then a random part for claims in the same millisecond. */
function createToken(now: Date): string {
    return `${now.toISOString()} ${Math.random().toString(TOKEN_RADIX).slice(FRACTION_START)}`;
}

/**
 * Deletes the lock only while it still holds `token`. A holder that outlived the expiry finds another invocation's
 * token, or none, and leaves it: deleting it would let a third invocation in alongside the second. The watch makes the
 * check and the delete one step; the transaction is discarded if the key changes in between.
 */
async function releaseIfHeld(
    redis: RedisLockClient,
    key: string,
    { token, expired }: Readonly<{ token: string; expired: string }>,
): Promise<void> {
    const transaction = await redis.watch(key);
    if ((await redis.get(key)) !== token) {
        await transaction.unwatch();
        console.error(expired);
        return;
    }

    await transaction.multi();
    await transaction.del(key);
    await transaction.exec();
}

/** An NX claim owns only its own release. Redis returns an empty string on contention. */
export async function claimRedisLock(
    redis: RedisLockClient,
    key: string,
    expired: string,
): Promise<(() => Promise<void>) | undefined> {
    const now = new Date();
    const token = createToken(now);
    const claim = await redis.set(key, token, { nx: true, expiration: addMinutes(now, LOCK_TTL_MINUTES) });
    if (claim !== "OK") {
        return undefined;
    }
    return async (): Promise<void> => {
        await releaseIfHeld(redis, key, { token, expired });
    };
}
