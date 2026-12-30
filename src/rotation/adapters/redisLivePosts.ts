import type { RedisPort } from "../../platform/index.js";
import type { Ending, Handover, LivePosts, OwnTextRecord } from "../ports.js";

// Live state in every installed subreddit, so these keys stay stable: thread config name -> ID of its live post,
// thread config name -> its unfinished handover (as JSON), thread config name -> its unfinished ending (as JSON), each
// live post's comment cap, and post ID -> its own text record (as JSON).
const STICKY_POST_STORE = "StickyPostStore";
const PENDING_HANDOVERS = "PendingHandovers";
const PENDING_ENDINGS = "PendingEndings";
const OWN_TEXT = "OwnText";
export const POST_CLAIM_KEYS = [STICKY_POST_STORE, PENDING_HANDOVERS, PENDING_ENDINGS] as const;

export type LivePostsRedis = RedisPort<"del" | "get" | "hDel" | "hGet" | "hGetAll" | "hKeys" | "hSet" | "set">;

function getCommentCapKey(postId: string): string {
    return `CommentCap:${postId}`;
}

function parseJson(stored: string): unknown {
    try {
        return JSON.parse(stored);
    } catch {
        return undefined;
    }
}

async function getCommentCap(redis: LivePostsRedis, postId: string): Promise<number | undefined> {
    const stored = await redis.get(getCommentCapKey(postId));
    if (stored === undefined) {
        return undefined;
    }

    const cap: unknown = parseJson(stored);
    if (typeof cap !== "number") {
        throw new TypeError(`Comment cap for post ${postId} is not a number.`);
    }

    return cap;
}

function isOptionalString(value: unknown): value is string | undefined {
    return value === undefined || typeof value === "string";
}

function isOptionalNumber(value: unknown): value is number | undefined {
    return value === undefined || typeof value === "number";
}

/** A handover as stored; one recorded before handovers kept a slot has none. */
function isHandover(value: unknown): value is Handover {
    return (
        typeof value === "object" &&
        value !== null &&
        "newPostId" in value &&
        typeof value.newPostId === "string" &&
        isOptionalString("oldPostId" in value ? value.oldPostId : undefined) &&
        isOptionalString("endNoteId" in value ? value.endNoteId : undefined) &&
        isOptionalNumber("slot" in value ? value.slot : undefined)
    );
}

function parseHandover(configName: string, stored: string): Handover {
    const handover: unknown = parseJson(stored);
    if (!isHandover(handover)) {
        throw new TypeError(`The stored handover of thread config ${configName} is not a handover.`);
    }

    return handover;
}

/** An ending as stored. */
function isEnding(value: unknown): value is Ending {
    return (
        typeof value === "object" &&
        value !== null &&
        "postId" in value &&
        typeof value.postId === "string" &&
        "finalNote" in value &&
        typeof value.finalNote === "string" &&
        isOptionalString("finalNoteId" in value ? value.finalNoteId : undefined)
    );
}

function parseEnding(configName: string, stored: string): Ending {
    const ending: unknown = parseJson(stored);
    if (!isEnding(ending)) {
        throw new TypeError(`The stored ending of thread config ${configName} is not an ending.`);
    }

    return ending;
}

/** A hash of thread config name -> a JSON record, each read by `parse`, which throws for one it cannot read. */
async function readRecords<Value>(
    redis: LivePostsRedis,
    key: string,
    parse: (configName: string, stored: string) => Value,
): Promise<Readonly<Record<string, Value>>> {
    const records = await redis.hGetAll(key);
    return Object.fromEntries(
        Object.entries(records).map(([configName, value]: readonly [string, string]): [string, Value] => [
            configName,
            parse(configName, value),
        ]),
    );
}

/**
 * A post's own text record as stored, or undefined when it has none. One that cannot be read is logged and read as
 * none, so the post takes its thread config's body again rather than every refresh of it failing.
 */
function readOwnTextRecord(postId: string, stored: string | undefined): OwnTextRecord | undefined {
    if (stored === undefined) {
        return undefined;
    }

    const value = parseJson(stored);
    if (
        typeof value === "object" &&
        value !== null &&
        "configName" in value &&
        typeof value.configName === "string" &&
        "moderator" in value &&
        typeof value.moderator === "string" &&
        "at" in value &&
        typeof value.at === "string"
    ) {
        return { configName: value.configName, moderator: value.moderator, at: new Date(value.at) };
    }

    console.warn(`Ignored the own text record of post ${postId}, which cannot be read.`);
    return undefined;
}

async function readOwnTextRecords(redis: LivePostsRedis): Promise<Readonly<Record<string, OwnTextRecord>>> {
    const records = await redis.hGetAll(OWN_TEXT);
    return Object.fromEntries(
        Object.entries(records).flatMap(([postId, value]: readonly [string, string]): [string, OwnTextRecord][] => {
            const record = readOwnTextRecord(postId, value);
            return record === undefined ? [] : [[postId, record]];
        }),
    );
}

async function readConfigNames(redis: LivePostsRedis): Promise<readonly string[]> {
    const [withLivePost, withHandover, withEnding] = await Promise.all([
        redis.hKeys(STICKY_POST_STORE),
        redis.hKeys(PENDING_HANDOVERS),
        redis.hKeys(PENDING_ENDINGS),
    ]);
    return [...new Set([...withLivePost, ...withHandover, ...withEnding])];
}

async function forget(
    redis: LivePostsRedis,
    configNames: readonly string[],
    postIds: readonly string[],
): Promise<void> {
    await redis.hDel(STICKY_POST_STORE, [...configNames]);
    await redis.hDel(PENDING_HANDOVERS, [...configNames]);
    await redis.hDel(PENDING_ENDINGS, [...configNames]);
    if (postIds.length > 0) {
        await redis.hDel(OWN_TEXT, [...postIds]);
        await redis.del(...postIds.map((postId): string => getCommentCapKey(postId)));
    }
}

/**
 * Live posts in the subreddit's Redis: one hash of live post IDs, one of unfinished handovers, one of unfinished
 * endings, one of own text records, and an expiring key per comment cap.
 */
export function redisLivePosts(redis: LivePostsRedis): LivePosts {
    return {
        all: async (): Promise<Readonly<Record<string, string>>> => await redis.hGetAll(STICKY_POST_STORE),
        get: async (configName: string): Promise<string | undefined> => await redis.hGet(STICKY_POST_STORE, configName),
        configNames: async (): Promise<readonly string[]> => await readConfigNames(redis),
        set: async (configName: string, postId: string): Promise<void> => {
            await redis.hSet(STICKY_POST_STORE, { [configName]: postId });
        },
        clearMapping: async (name: string): Promise<void> => {
            await redis.hDel(STICKY_POST_STORE, [name]);
        },
        forget: async (configNames: readonly string[], postIds: readonly string[]): Promise<void> => {
            await forget(redis, configNames, postIds);
        },
        handovers: async (): Promise<Readonly<Record<string, Handover>>> =>
            await readRecords(redis, PENDING_HANDOVERS, parseHandover),
        saveHandover: async (configName: string, handover: Handover): Promise<void> => {
            await redis.hSet(PENDING_HANDOVERS, { [configName]: JSON.stringify(handover) });
        },
        forgetHandover: async (configName: string): Promise<void> => {
            await redis.hDel(PENDING_HANDOVERS, [configName]);
        },
        endings: async (): Promise<Readonly<Record<string, Ending>>> =>
            await readRecords(redis, PENDING_ENDINGS, parseEnding),
        saveEnding: async (configName: string, ending: Ending): Promise<void> => {
            await redis.hSet(PENDING_ENDINGS, { [configName]: JSON.stringify(ending) });
        },
        forgetEnding: async (configName: string): Promise<void> => {
            await redis.hDel(PENDING_ENDINGS, [configName]);
        },
        getCommentCap: async (postId: string): Promise<number | undefined> => await getCommentCap(redis, postId),
        storeCommentCap: async (postId: string, commentCap: number): Promise<void> => {
            await redis.set(getCommentCapKey(postId), JSON.stringify(commentCap));
        },
        forgetCommentCap: async (postId: string): Promise<void> => {
            await redis.del(getCommentCapKey(postId));
        },
        ownTextRecords: async (): Promise<Readonly<Record<string, OwnTextRecord>>> => await readOwnTextRecords(redis),
        getOwnText: async (postId: string): Promise<OwnTextRecord | undefined> =>
            readOwnTextRecord(postId, await redis.hGet(OWN_TEXT, postId)),
        setOwnText: async (postId: string, record: OwnTextRecord): Promise<void> => {
            await redis.hSet(OWN_TEXT, { [postId]: JSON.stringify({ ...record, at: record.at.toISOString() }) });
        },
        forgetOwnText: async (postId: string): Promise<void> => {
            await redis.hDel(OWN_TEXT, [postId]);
        },
    };
}
