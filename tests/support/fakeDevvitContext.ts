import type { RedditClient, RedisClient, SchedulerClient } from "@devvit/web/server";
import type { T3 } from "@devvit/web/shared";
import { vi } from "vitest";
import type { Mock } from "vitest";
import type { ModeratorEntry } from "../../src/access/adapters/redditModerators.js";
import type { Caller } from "../../src/access/index.js";
import type { HistoryEditTransaction } from "../../src/changes/adapters/redisChangeHistory.js";
import type {
    ConfigurationContext,
    DevvitContext,
    RotationContext,
    ModeratorsContext,
} from "../../src/composition/ports.js";
import type { ConfigTransaction } from "../../src/configuration/adapters/redisConfigStore.js";
import type { LockReleaseTransaction } from "../../src/rotation/adapters/redisThreadLocks.js";
import type { AttachmentTransaction } from "../../src/rotation/adapters/redisWriteJournal.js";
import type { FakeRedditPost } from "./fakePosts.js";

const KEY_NOT_FOUND = -2;

/** The transaction commands used by configuration, history, post recovery and thread locks. */
export type TransactionClient = ConfigTransaction &
    HistoryEditTransaction &
    LockReleaseTransaction &
    AttachmentTransaction;

export interface FakeTransaction {
    readonly transaction: TransactionClient;
    readonly multi: Mock<ConfigTransaction["multi"]>;
    readonly del: Mock<ConfigTransaction["del"]>;
    readonly exec: Mock<ConfigTransaction["exec"]>;
    readonly unwatch: Mock<ConfigTransaction["unwatch"]>;
    readonly hSet: Mock<AttachmentTransaction["hSet"]>;
    readonly set: Mock<ConfigTransaction["set"]>;
    readonly expire: Mock<ConfigTransaction["expire"]>;
    readonly zAdd: Mock<ConfigTransaction["zAdd"]>;
    readonly zRem: Mock<HistoryEditTransaction["zRem"]>;
    readonly zRemRangeByRank: Mock<ConfigTransaction["zRemRangeByRank"]>;
    readonly zRemRangeByScore: Mock<ConfigTransaction["zRemRangeByScore"]>;
}

export interface FakeRedis {
    readonly del: Mock<RedisClient["del"]>;
    readonly get: Mock<RedisClient["get"]>;
    readonly hDel: Mock<RedisClient["hDel"]>;
    readonly hGet: Mock<RedisClient["hGet"]>;
    readonly hGetAll: Mock<RedisClient["hGetAll"]>;
    readonly hKeys: Mock<RedisClient["hKeys"]>;
    readonly hSet: Mock<RedisClient["hSet"]>;
    readonly hSetNX: Mock<RedisClient["hSetNX"]>;
    readonly set: Mock<RedisClient["set"]>;
    readonly watch: Mock<(key: string) => Promise<TransactionClient>>;
    readonly expireTime: Mock<RedisClient["expireTime"]>;
    readonly zAdd: Mock<RedisClient["zAdd"]>;
    readonly zRange: Mock<RedisClient["zRange"]>;
    readonly zRem: Mock<RedisClient["zRem"]>;
    readonly zRemRangeByRank: Mock<RedisClient["zRemRangeByRank"]>;
    readonly zRemRangeByScore: Mock<RedisClient["zRemRangeByScore"]>;
    /** The transaction every `watch` call returns. */
    readonly transaction: FakeTransaction;
}

export type CreateModInboxConversation = RedditClient["modMail"]["createModInboxConversation"];

type DevvitReddit = ConfigurationContext["reddit"] & ModeratorsContext["reddit"] & RotationContext["reddit"];

export interface FakeReddit {
    readonly modMail: Readonly<{ createModInboxConversation: Mock<CreateModInboxConversation> }>;
    readonly getCurrentUsername: Mock<DevvitReddit["getCurrentUsername"]>;
    readonly getModerators: Mock<DevvitReddit["getModerators"]>;
    readonly getCommentById: Mock<DevvitReddit["getCommentById"]>;
    readonly getCurrentSubreddit: Mock<DevvitReddit["getCurrentSubreddit"]>;
    /** Typed as one post that both rotation and the highlights adapter read: a mock of their intersection would not be. */
    readonly getPostById: Mock<(id: T3) => Promise<FakeRedditPost>>;
    readonly getWikiPage: Mock<DevvitReddit["getWikiPage"]>;
    readonly getWikiPages: Mock<DevvitReddit["getWikiPages"]>;
    readonly getWikiPageRevisions: Mock<DevvitReddit["getWikiPageRevisions"]>;
    readonly submitPost: Mock<DevvitReddit["submitPost"]>;
    readonly updateWikiPage: Mock<DevvitReddit["updateWikiPage"]>;
    readonly updateWikiPageSettings: Mock<DevvitReddit["updateWikiPageSettings"]>;
}

export interface FakeScheduler {
    readonly cancelJob: Mock<SchedulerClient["cancelJob"]>;
    readonly listJobs: Mock<SchedulerClient["listJobs"]>;
    readonly runJob: Mock<SchedulerClient["runJob"]>;
}

export interface FakeDevvitContext {
    readonly context: DevvitContext;
    readonly redis: FakeRedis;
    readonly reddit: FakeReddit;
    readonly scheduler: FakeScheduler;
}

/** The account ID the fakes give the user `username`, as Reddit's request context and moderator listing carry it. */
export function userIdOf(username: string): string {
    return `t2_${username}`;
}

/** A moderator listing of `entries`, as getModerators returns one, each with the ID userIdOf gives its name. */
export function listingOf(
    entries: readonly Readonly<{ username: string; permissions: readonly string[] }>[],
): ReturnType<DevvitReddit["getModerators"]> {
    return {
        all: async (): Promise<readonly ModeratorEntry[]> =>
            await Promise.resolve(
                entries.map(
                    (entry: Readonly<{ username: string; permissions: readonly string[] }>): ModeratorEntry => ({
                        id: userIdOf(entry.username),
                        username: entry.username,
                        moderatorInfo: { modPermissions: entry.permissions },
                    }),
                ),
            ),
    };
}

function createFakeReddit(): FakeReddit {
    return {
        modMail: {
            createModInboxConversation: vi.fn<CreateModInboxConversation>().mockResolvedValue("conversation-id"),
        },
        getCurrentUsername: vi.fn<DevvitReddit["getCurrentUsername"]>().mockResolvedValue(undefined),
        getModerators: vi.fn<DevvitReddit["getModerators"]>().mockReturnValue(listingOf([])),
        getCommentById: vi.fn<DevvitReddit["getCommentById"]>(),
        getCurrentSubreddit: vi.fn<DevvitReddit["getCurrentSubreddit"]>().mockResolvedValue({
            getHighlightedPosts: async (): Promise<[]> => await Promise.resolve([]),
            reorderHighlightedPosts: async (): Promise<void> => {
                await Promise.resolve();
            },
        }),
        getPostById: vi.fn<(id: T3) => Promise<FakeRedditPost>>(),
        getWikiPage: vi.fn<DevvitReddit["getWikiPage"]>(),
        getWikiPages: vi.fn<DevvitReddit["getWikiPages"]>().mockResolvedValue([]),
        getWikiPageRevisions: vi.fn<DevvitReddit["getWikiPageRevisions"]>(),
        submitPost: vi.fn<DevvitReddit["submitPost"]>(),
        updateWikiPage: vi.fn<DevvitReddit["updateWikiPage"]>().mockResolvedValue(undefined),
        updateWikiPageSettings: vi.fn<DevvitReddit["updateWikiPageSettings"]>().mockResolvedValue(undefined),
    };
}

/**
 * A transaction whose commands are typed mocks. Queued commands resolve to nothing: the adapters ignore what Devvit's
 * transaction client returns for them.
 */
function createFakeTransaction(): FakeTransaction {
    const commands = {
        multi: vi.fn<ConfigTransaction["multi"]>().mockResolvedValue(undefined),
        del: vi.fn<ConfigTransaction["del"]>(),
        exec: vi.fn<ConfigTransaction["exec"]>().mockResolvedValue([]),
        unwatch: vi.fn<ConfigTransaction["unwatch"]>(),
        hSet: vi.fn<AttachmentTransaction["hSet"]>(),
        set: vi.fn<ConfigTransaction["set"]>(),
        expire: vi.fn<ConfigTransaction["expire"]>(),
        zAdd: vi.fn<ConfigTransaction["zAdd"]>(),
        zRem: vi.fn<HistoryEditTransaction["zRem"]>(),
        zRemRangeByRank: vi.fn<ConfigTransaction["zRemRangeByRank"]>(),
        zRemRangeByScore: vi.fn<ConfigTransaction["zRemRangeByScore"]>(),
    };
    return { transaction: commands, ...commands };
}

/**
 * A Devvit context whose every dependency is a typed mock with an empty-store default, for a request from the user
 * `userId` (undefined: no one logged in, as for a trigger or a scheduled job).
 */
export function createFakeDevvitContext(subredditName = "testsub", userId?: string): FakeDevvitContext {
    const transaction = createFakeTransaction();
    const redis: FakeRedis = {
        del: vi.fn<RedisClient["del"]>().mockResolvedValue(undefined),
        get: vi.fn<RedisClient["get"]>().mockResolvedValue(undefined),
        hDel: vi.fn<RedisClient["hDel"]>().mockResolvedValue(0),
        hGet: vi.fn<RedisClient["hGet"]>().mockResolvedValue(undefined),
        hGetAll: vi.fn<RedisClient["hGetAll"]>().mockResolvedValue({}),
        hKeys: vi.fn<RedisClient["hKeys"]>().mockResolvedValue([]),
        hSet: vi.fn<RedisClient["hSet"]>().mockResolvedValue(0),
        hSetNX: vi.fn<RedisClient["hSetNX"]>().mockResolvedValue(1),
        set: vi.fn<RedisClient["set"]>().mockResolvedValue("OK"),
        watch: vi.fn<(key: string) => Promise<TransactionClient>>().mockResolvedValue(transaction.transaction),
        expireTime: vi.fn<RedisClient["expireTime"]>().mockResolvedValue(KEY_NOT_FOUND),
        zAdd: vi.fn<RedisClient["zAdd"]>().mockResolvedValue(1),
        zRem: vi.fn<RedisClient["zRem"]>().mockResolvedValue(0),
        zRange: vi.fn<RedisClient["zRange"]>().mockResolvedValue([]),
        zRemRangeByRank: vi.fn<RedisClient["zRemRangeByRank"]>().mockResolvedValue(0),
        zRemRangeByScore: vi.fn<RedisClient["zRemRangeByScore"]>().mockResolvedValue(0),
        transaction,
    };
    const reddit = createFakeReddit();
    const scheduler: FakeScheduler = {
        cancelJob: vi.fn<SchedulerClient["cancelJob"]>().mockResolvedValue(undefined),
        listJobs: vi.fn<SchedulerClient["listJobs"]>().mockResolvedValue([]),
        runJob: vi.fn<SchedulerClient["runJob"]>().mockResolvedValue("job-id"),
    };

    return {
        context: {
            appSlug: "ukpol-sticky",
            redis,
            reddit,
            scheduler,
            subredditId: "t5_testsub",
            subredditName,
            userId,
        },
        redis,
        reddit,
        scheduler,
    };
}

/**
 * A request's context from `caller`: their user ID, their name as Reddit gives it, and the subreddit's moderator
 * listing, which holds their entry when they moderate it and another moderator's either way.
 */
export function createCallerContext(caller: Caller): FakeDevvitContext {
    const username = caller.kind === "moderator" ? caller.moderator.username : caller.username;
    const fakes = createFakeDevvitContext("testsub", username === undefined ? undefined : userIdOf(username));
    fakes.reddit.getCurrentUsername.mockResolvedValue(username);
    fakes.reddit.getModerators.mockReturnValue(
        listingOf([
            { username: "another_moderator", permissions: ["all"] },
            ...(caller.kind === "moderator" ? [caller.moderator] : []),
        ]),
    );
    return fakes;
}
