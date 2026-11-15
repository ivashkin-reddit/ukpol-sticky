import type { RedisClient, SchedulerClient, TxClientLike } from "@devvit/web/server";

// The parts of Devvit Web's clients and request context that adapters use. Each adapter declares only what it calls;
// Devvit's clients satisfy these types, and tests supply exact typed fakes for them.

export type RedisPort<Method extends keyof RedisClient> = Readonly<Pick<RedisClient, Method>>;

/** The parts of a Redis transaction an adapter queues commands on; Devvit's transaction client satisfies it. */
export type RedisTransactionPort<Method extends keyof TxClientLike> = Readonly<Pick<TxClientLike, Method>>;

export type SchedulerPort<Method extends keyof SchedulerClient> = Readonly<Pick<SchedulerClient, Method>>;

/** The subreddit the request is for, as Devvit Web's request context names it. */
export type SubredditNamePort = Readonly<{ subredditName: string }>;
