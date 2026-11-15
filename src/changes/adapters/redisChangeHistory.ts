import type { RedisPort, RedisTransactionPort } from "../../platform/index.js";
import { KEPT_CHANGES, oldestKept } from "../domain/changeRules.js";
import type {
    Change,
    FieldChange,
    MoveEntry,
    OwnTextEntry,
    PinAction,
    PostRef,
    ReplaceEntry,
    ReplaceSource,
    ThreadAction,
    ThreadEntry,
} from "../domain/changeRules.js";
import type { ChangeHistoryStore } from "../ports.js";

// Live state in every installed subreddit, so the key stays stable: a sorted set of changes, each scored by its time
// in milliseconds and stored as JSON.
const CHANGE_HISTORY = "ChangeHistory";
const LOGGED_MEMBER_LENGTH = 200;
const PIN_ACTIONS: readonly PinAction[] = ["moved", "pinned", "relabelled", "unpinned"];
const THREAD_ACTIONS: readonly ThreadAction[] = ["added", "changed", "deleted", "paused", "resumed"];
const REPLACE_SOURCES: readonly ReplaceSource[] = ["configPage", "import", "restore"];

export type ChangeHistoryRedis = RedisPort<"zAdd" | "zRange" | "zRemRangeByRank" | "zRemRangeByScore">;

/** The commands that add a change, queued on another module's transaction. */
export type ChangeHistoryTransaction = RedisTransactionPort<"zAdd" | "zRemRangeByRank" | "zRemRangeByScore">;

type JsonRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOptionalNumber(value: unknown): value is number | undefined {
    return value === undefined || typeof value === "number";
}

function isOptionalString(value: unknown): value is string | undefined {
    return value === undefined || typeof value === "string";
}

function isStringList(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.every((item: unknown): boolean => typeof item === "string");
}

function readPostRef(value: unknown): PostRef | undefined {
    if (!isRecord(value)) {
        return undefined;
    }

    const { id, title } = value;
    return typeof id === "string" && typeof title === "string" ? { id, title } : undefined;
}

function readAction(value: unknown): PinAction | undefined {
    return PIN_ACTIONS.find((action: PinAction): boolean => action === value);
}

function parseJson(member: string): unknown {
    try {
        return JSON.parse(member);
    } catch {
        return undefined;
    }
}

/** The post Reddit unpinned, as stored: absent for none; "invalid" when present but not a post. */
function readUnpinned(value: unknown): PostRef | "invalid" | undefined {
    return value === undefined ? undefined : (readPostRef(value) ?? "invalid");
}

/** The pin change a stored record holds, or undefined when it holds none. */
function readPinChange(record: JsonRecord): Change | undefined {
    const { at, moderator, fromSlot, toSlot, label } = record;
    const action = readAction(record["action"]);
    const post = readPostRef(record["post"]);
    const unpinned = readUnpinned(record["unpinned"]);
    if (
        typeof at !== "string" ||
        typeof moderator !== "string" ||
        action === undefined ||
        post === undefined ||
        unpinned === "invalid" ||
        !isOptionalNumber(fromSlot) ||
        !isOptionalNumber(toSlot) ||
        !isOptionalString(label)
    ) {
        return undefined;
    }

    return { kind: "pin", at: new Date(at), moderator, action, post, fromSlot, toSlot, label, unpinned };
}

function readFieldChange(value: unknown): FieldChange | undefined {
    if (!isRecord(value)) {
        return undefined;
    }

    const { field, before, after } = value;
    return typeof field === "string" && isOptionalString(before) && isOptionalString(after)
        ? { field, before, after }
        : undefined;
}

/** A stored list of field changes; undefined when it is not one, or any of its entries cannot be read. */
function readFieldChanges(value: unknown): readonly FieldChange[] | undefined {
    if (!Array.isArray(value)) {
        return undefined;
    }

    const fields = value.map(readFieldChange);
    return fields.every((field: FieldChange | undefined): field is FieldChange => field !== undefined)
        ? fields
        : undefined;
}

/** The thread change a stored record holds, or undefined when it holds none. */
function readThreadEntry(record: JsonRecord): ThreadEntry | undefined {
    const { at, moderator, configName } = record;
    const action = THREAD_ACTIONS.find((candidate: ThreadAction): boolean => candidate === record["action"]);
    const fields = readFieldChanges(record["fields"]);
    if (
        typeof at !== "string" ||
        typeof moderator !== "string" ||
        typeof configName !== "string" ||
        action === undefined ||
        fields === undefined
    ) {
        return undefined;
    }

    return { kind: "thread", at: new Date(at), moderator, action, configName, fields };
}

/** The replacement a stored record holds, or undefined when it holds none. */
function readReplaceEntry(record: JsonRecord): ReplaceEntry | undefined {
    const { at, moderator, revisionId, added, changed, deleted, paused, resumed } = record;
    const source = REPLACE_SOURCES.find((candidate: ReplaceSource): boolean => candidate === record["source"]);
    if (
        typeof at !== "string" ||
        !isOptionalString(moderator) ||
        !isOptionalString(revisionId) ||
        source === undefined ||
        !isStringList(added) ||
        !isStringList(changed) ||
        !isStringList(deleted) ||
        !isStringList(paused) ||
        !isStringList(resumed)
    ) {
        return undefined;
    }

    return {
        kind: "replace",
        at: new Date(at),
        moderator,
        source,
        revisionId,
        added,
        changed,
        deleted,
        paused,
        resumed,
    };
}

/** The move a stored record holds, or undefined when it holds none. */
function readMoveEntry(record: JsonRecord): MoveEntry | undefined {
    const { at, revisionId } = record;
    return typeof at === "string" && isOptionalString(revisionId)
        ? { kind: "move", at: new Date(at), revisionId }
        : undefined;
}

/** The own text change a stored record holds, or undefined when it holds none. */
function readOwnTextEntry(record: JsonRecord): OwnTextEntry | undefined {
    const { at, moderator, configName, lengthBefore, lengthAfter } = record;
    const post = readPostRef(record["post"]);
    if (
        typeof at !== "string" ||
        typeof moderator !== "string" ||
        typeof configName !== "string" ||
        post === undefined ||
        typeof lengthBefore !== "number" ||
        typeof lengthAfter !== "number"
    ) {
        return undefined;
    }

    return { kind: "ownText", at: new Date(at), moderator, configName, post, lengthBefore, lengthAfter };
}

/** The change a stored member holds, or undefined when it holds none, or a kind this version does not know. */
function parseChange(member: string): Change | undefined {
    const value = parseJson(member);
    if (!isRecord(value)) {
        return undefined;
    }

    switch (value["kind"]) {
        case "pin":
            return readPinChange(value);
        case "thread":
            return readThreadEntry(value);
        case "replace":
            return readReplaceEntry(value);
        case "move":
            return readMoveEntry(value);
        case "ownText":
            return readOwnTextEntry(value);
        default:
            return undefined;
    }
}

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
