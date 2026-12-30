import type {
    Change,
    EndingReason,
    FieldChange,
    MoveEntry,
    OwnTextEntry,
    PinAction,
    RecordedPost,
    ReplaceEntry,
    ReplaceSource,
    RotationEntry,
    ThreadAction,
    ThreadEntry,
} from "../domain/changeRules.js";

// The change history's stored entries read back, kind by kind: each is JSON, untrusted until every field is checked,
// and a kind this version does not know reads as none.

const PIN_ACTIONS: readonly PinAction[] = ["moved", "pinned", "relabelled", "unpinned"];
const THREAD_ACTIONS: readonly ThreadAction[] = [
    "added",
    "changed",
    "deleted",
    "ended",
    "paused",
    "resumed",
    "startedAgain",
    "sunsetCancelled",
    "sunsetSet",
];
const REPLACE_SOURCES: readonly ReplaceSource[] = ["configPage", "import", "restore", "pauseAll"];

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

function readPostRef(value: unknown): RecordedPost | undefined {
    if (!isRecord(value)) {
        return undefined;
    }

    const { id, title, deleted, configName } = value;
    if (typeof id !== "string") {
        return undefined;
    }

    const ref = typeof configName === "string" && configName !== "" ? { id, configName } : { id };
    if (deleted === true) {
        return { ...ref, deleted };
    }

    return typeof title === "string" ? { ...ref, title } : undefined;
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
function readUnpinned(value: unknown): RecordedPost | "invalid" | undefined {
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

/** The ending reason a stored record holds: absent for none; "invalid" when present but not one. */
function readEndingReason(value: unknown): EndingReason | "invalid" | undefined {
    if (value === undefined) {
        return undefined;
    }

    if (!isRecord(value)) {
        return "invalid";
    }

    switch (value["kind"]) {
        case "ageLimit":
            return typeof value["hours"] === "number" ? { kind: "ageLimit", hours: value["hours"] } : "invalid";
        case "commentCap": {
            const { commentCap, sunset } = value;
            return typeof commentCap === "number" && typeof sunset === "boolean"
                ? { kind: "commentCap", commentCap, sunset }
                : "invalid";
        }
        case "rotationTime":
            return { kind: "rotationTime" };
        default:
            return "invalid";
    }
}

/** The thread change a stored record holds, or undefined when it holds none. */
function readThreadEntry(record: JsonRecord): ThreadEntry | undefined {
    const { at, moderator, configName } = record;
    const action = THREAD_ACTIONS.find((candidate: ThreadAction): boolean => candidate === record["action"]);
    const fields = readFieldChanges(record["fields"]);
    const endedBecause = readEndingReason(record["endedBecause"]);
    if (
        typeof at !== "string" ||
        !isOptionalString(moderator) ||
        typeof configName !== "string" ||
        action === undefined ||
        fields === undefined ||
        endedBecause === "invalid"
    ) {
        return undefined;
    }

    return {
        kind: "thread",
        at: new Date(at),
        moderator,
        action,
        configName,
        fields,
        ...(endedBecause === undefined ? {} : { endedBecause }),
    };
}

/** The Rotate now a stored record holds, or undefined when it holds none. */
function readRotationEntry(record: JsonRecord): RotationEntry | undefined {
    const { at, moderator, configName } = record;
    const retired = readPostRef(record["retired"]);
    const published = readPostRef(record["published"]);
    if (
        typeof at !== "string" ||
        typeof moderator !== "string" ||
        typeof configName !== "string" ||
        retired === undefined ||
        published === undefined
    ) {
        return undefined;
    }

    return { kind: "rotation", at: new Date(at), moderator, configName, retired, published };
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
export function parseChange(member: string): Change | undefined {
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
        case "rotation":
            return readRotationEntry(value);
        default:
            return undefined;
    }
}
