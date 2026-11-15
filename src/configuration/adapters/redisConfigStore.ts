import type { Change, MoveEntry } from "../../changes/index.js";
import type { RedisPort, RedisTransactionPort } from "../../platform/index.js";
import { fingerprint } from "../domain/fingerprint.js";
import { checkThreadConfigSchema } from "../domain/threadConfig.js";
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
const LAST_REVISION_KEY = "LastRevision";
const LAST_REJECTED_REVISION_KEY = "LastRejectedRevision";
const CONFIG_PAGE_RETIRED = "ConfigPageRetired";

/** The commands the configuration adapters queue on a Redis transaction. */
export type ConfigTransaction = RedisTransactionPort<
    "del" | "exec" | "multi" | "set" | "unwatch" | "zAdd" | "zRemRangeByRank" | "zRemRangeByScore"
>;

export type ConfigStoreRedis = RedisPort<"get" | "set"> &
    Readonly<{ watch: (key: string) => Promise<ConfigTransaction> }>;

/** Adds a change history entry on a transaction; the changes adapter supplies it, so the entry's layout stays there. */
export type AddChangeInTransaction = (
    transaction: RedisTransactionPort<"zAdd" | "zRemRangeByRank" | "zRemRangeByScore">,
    change: Change,
) => Promise<void>;

// WORKAROUND: a transaction that failed because its watched key changed is told apart by its error message
//   cause: Devvit's Redis reports EXEC after a watched key changed as a generic gRPC error,
//     "2 UNKNOWN: redis: transaction failed" (probed on r/ukpol_megabot_dev, 2026-11-15), with no typed error and no
//     null result.
//   blocked: the error is raised inside Devvit's Redis plugin; this repo cannot give it a type.
//   fix: test for Devvit's typed abort, or exec()'s null result, once @devvit/redis provides one.
//   until: @devvit/redis types exec()'s outcome on an aborted transaction.
// An error this test misses is thrown, and the route answers its fixed toast: the failure is safe, not silent.
const TRANSACTION_FAILED = "transaction failed";

function parseStoredJson(stored: string): unknown {
    try {
        const parsed: unknown = JSON.parse(stored);
        return parsed;
    } catch (error: unknown) {
        if (!(error instanceof SyntaxError)) {
            throw error;
        }

        throw new UnreadableConfigError(
            `Stored configuration (Redis key "${CONFIG_STORAGE}") is not JSON: ${error.message}`,
            { cause: error },
        );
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

function isTransactionConflict(error: unknown): boolean {
    return error instanceof Error && error.message.includes(TRANSACTION_FAILED);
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

/** Runs the queued commands; "conflict", writing nothing, when a watched key changed since it was read. */
async function execOrConflict(transaction: ConfigTransaction): Promise<"committed" | "conflict"> {
    try {
        await transaction.exec();
        return "committed";
    } catch (error: unknown) {
        if (isTransactionConflict(error)) {
            return "conflict";
        }

        throw error;
    }
}

/** Writes the list and its entry on `transaction`; "conflict" when the watched list changed since it was read. */
async function commitList(
    transaction: ConfigTransaction,
    write: Readonly<{ configs: readonly ThreadConfig[]; entry: Change; addChange: AddChangeInTransaction }>,
): Promise<"committed" | "conflict"> {
    await transaction.multi();
    await transaction.set(CONFIG_STORAGE, JSON.stringify(write.configs));
    await write.addChange(transaction, write.entry);
    return await execOrConflict(transaction);
}

/**
 * The stored thread configs as a list a change replaces in one transaction: read under a watch with the plain client
 * (a command on the transaction client before multi() returns the client, not a value), then the list and its change
 * history entry written together, or neither when anything wrote the list meanwhile.
 */
export function redisThreadConfigStore(redis: ConfigStoreRedis, addChange: AddChangeInTransaction): ThreadConfigStore {
    return {
        read: async (): Promise<ListRead> => toListRead(await redis.get(CONFIG_STORAGE)),
        begin: async (): Promise<ListTransaction> => {
            const transaction = await redis.watch(CONFIG_STORAGE);
            return {
                ...toListRead(await redis.get(CONFIG_STORAGE)),
                commit: async (configs: readonly ThreadConfig[], entry: Change): Promise<"committed" | "conflict"> =>
                    await commitList(transaction, { configs, entry, addChange }),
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

    throw new TypeError(`The stored retirement marker (Redis key "${CONFIG_PAGE_RETIRED}") is not one: ${stored}`);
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
