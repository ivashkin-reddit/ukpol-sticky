import type { RedisClient, SchedulerClient, TxClientLike } from "@devvit/web/server";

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
