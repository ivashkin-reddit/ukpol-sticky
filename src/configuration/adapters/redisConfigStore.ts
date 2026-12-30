import type { Change, MoveEntry } from "../../changes/index.js";
import { execOrConflict } from "../../platform/index.js";
import type { RedisPort, RedisTransactionPort } from "../../platform/index.js";
import { checkThreadConfigSchema } from "../codecs/schema.js";
import type { ConfigSaveEntry } from "../domain/changeEntry.js";
import { fingerprint } from "../domain/fingerprint.js";
import type { ThreadConfig } from "../domain/threadConfig.js";
import { UnreadableConfigError } from "../ports.js";
import type {
    ConfigStore,
    ListRead,
    ListTransaction,
    RetiredMarker,
    RetirementRecord,
    StoredList,
    ThreadConfigStore,
} from "../ports.js";

// Live state in every installed subreddit, so these keys stay stable: the stored thread configs; the config page
// revision they last came from and the revision most recently rejected, which the retirement deletes; and the
// retirement's marker.
const CONFIG_STORAGE = "Configuration";
// The flag is only set alongside Configuration. Watching that key also protects a final wiki
// revision against a Web save between reading the flag and executing the transaction.
const WEB_CONFIG_SAVED = "WebConfigSaved";
const LAST_REVISION_KEY = "LastRevision";
const LAST_REJECTED_REVISION_KEY = "LastRejectedRevision";
const CONFIG_PAGE_RETIRED = "ConfigPageRetired";

/** The commands the configuration adapters queue on a Redis transaction. */
export type ConfigTransaction = RedisTransactionPort<
    "del" | "exec" | "expire" | "multi" | "set" | "unwatch" | "zAdd" | "zRemRangeByRank" | "zRemRangeByScore"
>;

export type ConfigStoreRedis = RedisPort<"get" | "set"> &
    Readonly<{ watch: (key: string, ...others: readonly string[]) => Promise<ConfigTransaction> }>;

/** Adds a change history entry on a transaction; the changes adapter supplies it, so the entry's layout stays there. */
export type AddChangeInTransaction = (
    transaction: RedisTransactionPort<"expire" | "zAdd" | "zRemRangeByRank" | "zRemRangeByScore">,
    change: Change,
) => Promise<void>;

function parseStoredJson(stored: string): unknown {
    try {
        const parsed: unknown = JSON.parse(stored);
        return parsed;
    } catch (error: unknown) {
        if (!(error instanceof SyntaxError)) {
            throw error;
        }

        throw new UnreadableConfigError(`Stored configuration (Redis key "${CONFIG_STORAGE}") is not JSON.`);
    }
}

function parseStoredConfigs(stored: string): readonly ThreadConfig[] {
    const schemaCheck = checkThreadConfigSchema(parseStoredJson(stored));
    if (schemaCheck.kind === "invalid") {
        throw new UnreadableConfigError(
            `Stored configuration (Redis key "${CONFIG_STORAGE}") is invalid: ${schemaCheck.errors}`,
        );
    }

    return schemaCheck.configs;
}

async function readConfigs(redis: ConfigStoreRedis): Promise<readonly ThreadConfig[] | undefined> {
    const stored = await redis.get(CONFIG_STORAGE);
    return stored === undefined ? undefined : parseStoredConfigs(stored);
}

function readList(stored: string | undefined): StoredList {
    if (stored === undefined) {
        return { kind: "absent" };
    }

    try {
        return { kind: "readable", configs: parseStoredConfigs(stored) };
    } catch (error: unknown) {
        if (error instanceof UnreadableConfigError) {
            return { kind: "unreadable", reason: error.message };
        }

        throw error;
    }
}

function toListRead(stored: string | undefined): ListRead {
    return { list: readList(stored), listFingerprint: fingerprint(stored ?? null) };
}

/** Writes the list and its entry on `transaction`; "conflict" when the watched list changed since it was read. */
async function commitList(
    transaction: ConfigTransaction,
    write: Readonly<{ configs: readonly ThreadConfig[]; entry: ConfigSaveEntry; addChange: AddChangeInTransaction }>,
): Promise<"committed" | "conflict"> {
    await transaction.multi();
    await transaction.set(CONFIG_STORAGE, JSON.stringify(write.configs));
    if (write.entry.kind !== "replace" || write.entry.source !== "configPage") {
        await transaction.set(WEB_CONFIG_SAVED, "1");
    }
    await write.addChange(transaction, write.entry);
    return await execOrConflict(transaction);
}

/**
 * The stored thread configs as a list a change replaces in one transaction: read under a watch with the plain client
 * (a command on the transaction client before multi() returns the client, not a value), then the list and its change
 * history entry written together, or neither when anything wrote the list meanwhile.
 */
export function redisThreadConfigStore(
    redis: ConfigStoreRedis,
    addChange: AddChangeInTransaction,
    guards: Readonly<{ always: readonly string[]; livePost: readonly string[] }> = { always: [], livePost: [] },
): ThreadConfigStore {
    return {
        read: async (): Promise<ListRead> => toListRead(await redis.get(CONFIG_STORAGE)),
        begin: async (watch?: "livePost"): Promise<ListTransaction> => {
            const postKeys = watch === "livePost" ? guards.livePost : [];
            const transaction = await redis.watch(CONFIG_STORAGE, ...guards.always, ...postKeys);
            return {
                ...toListRead(await redis.get(CONFIG_STORAGE)),
                hasWebSave: async (): Promise<boolean> => (await redis.get(WEB_CONFIG_SAVED)) !== undefined,
                commit: async (
                    configs: readonly ThreadConfig[],
                    entry: ConfigSaveEntry,
                ): Promise<"committed" | "conflict"> => await commitList(transaction, { configs, entry, addChange }),
                abandon: async (): Promise<void> => {
                    await transaction.unwatch();
                },
            };
        },
    };
}

function isOptionalString(value: unknown): value is string | undefined {
    return value === undefined || typeof value === "string";
}

/** The retirement marker as stored; a value that is not one throws, so the retirement stops rather than guess. */
function readMarker(stored: string | undefined): RetiredMarker | undefined {
    if (stored === undefined) {
        return undefined;
    }

    const value: unknown = JSON.parse(stored);
    if (
        typeof value === "object" &&
        value !== null &&
        "at" in value &&
        typeof value.at === "string" &&
        isOptionalString("revisionId" in value ? value.revisionId : undefined) &&
        "noticeWritten" in value &&
        typeof value.noticeWritten === "boolean" &&
        "problemsAlerted" in value &&
        typeof value.problemsAlerted === "boolean"
    ) {
        const revisionId = "revisionId" in value && typeof value.revisionId === "string" ? value.revisionId : undefined;
        return {
            at: new Date(value.at),
            revisionId,
            noticeWritten: value.noticeWritten,
            problemsAlerted: value.problemsAlerted,
        };
    }

    throw new TypeError(`The stored retirement marker (Redis key "${CONFIG_PAGE_RETIRED}") is not one.`);
}

function writeMarker(marker: RetiredMarker): string {
    return JSON.stringify({ ...marker, at: marker.at.toISOString() });
}

/**
 * Marks the config page retired, adds the move to the change history and deletes the config page's revision records, in
 * one transaction; "already" when a marker is stored, or another invocation stores one meanwhile.
 */
async function markRetired(
    redis: ConfigStoreRedis,
    retirement: Readonly<{ marker: RetiredMarker; entry: MoveEntry; addChange: AddChangeInTransaction }>,
): Promise<"already" | "marked"> {
    const transaction = await redis.watch(CONFIG_PAGE_RETIRED);
    if ((await redis.get(CONFIG_PAGE_RETIRED)) !== undefined) {
        await transaction.unwatch();
        return "already";
    }

    await transaction.multi();
    await transaction.set(CONFIG_PAGE_RETIRED, writeMarker(retirement.marker));
    await retirement.addChange(transaction, retirement.entry);
    await transaction.del(LAST_REVISION_KEY, LAST_REJECTED_REVISION_KEY);
    return (await execOrConflict(transaction)) === "committed" ? "marked" : "already";
}

/** The config page's retirement in the subreddit's Redis: a marker, written once with its change history entry. */
export function redisRetirementRecord(redis: ConfigStoreRedis, addChange: AddChangeInTransaction): RetirementRecord {
    return {
        read: async (): Promise<RetiredMarker | undefined> => readMarker(await redis.get(CONFIG_PAGE_RETIRED)),
        markRetired: async (marker: RetiredMarker, entry: MoveEntry): Promise<"already" | "marked"> =>
            await markRetired(redis, { marker, entry, addChange }),
        update: async (marker: RetiredMarker): Promise<void> => {
            await redis.set(CONFIG_PAGE_RETIRED, writeMarker(marker));
        },
    };
}

/** The configuration module's state in the subreddit's Redis. */
export function redisConfigStore(redis: ConfigStoreRedis): ConfigStore {
    return {
        readConfigs: async (): Promise<readonly ThreadConfig[] | undefined> => await readConfigs(redis),
        readAcceptedRevision: async (): Promise<string | undefined> => await redis.get(LAST_REVISION_KEY),
        writeAcceptedRevision: async (revisionId: string): Promise<void> => {
            await redis.set(LAST_REVISION_KEY, revisionId);
        },
        readRejectedRevision: async (): Promise<string | undefined> => await redis.get(LAST_REJECTED_REVISION_KEY),
        writeRejectedRevision: async (revisionId: string): Promise<void> => {
            await redis.set(LAST_REJECTED_REVISION_KEY, revisionId);
        },
    };
}
