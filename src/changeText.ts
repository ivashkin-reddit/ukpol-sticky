import type { Change, FieldChange, PinChange, ReplaceEntry, ThreadEntry } from "./changes/index.js";
import { formatUtc } from "./statusText.js";

// The change history's wording, in CONTEXT.md's terms: one line a change, for the status and the forms.

/** The most of a post title one change shows: five changes share a field. */
const MAX_CHANGE_TITLE = 80;

/** Who made a change no moderator made, as a restore and the upgrade are. */
const APP_NAME = "Sticky Manager";

/** Thread config fields in moderators' words; a field missing here shows as its name. */
const FIELD_NAMES: Readonly<Record<string, string>> = {
    title: "title",
    frequency: "frequency",
    postTime: "post time",
    sticky: "pin",
    slot: "pin",
    maxComments: "comment cap",
    lockOnRefresh: "lock",
    endNote: "end note",
    body: "body",
    enabled: "running",
};

function quoted(title: string): string {
    return `"${title.length > MAX_CHANGE_TITLE ? `${title.slice(0, MAX_CHANGE_TITLE - 1)}…` : title}"`;
}

function describePinAction(change: PinChange): string {
    const post = quoted(change.post.title);
    const label = change.label === undefined ? "" : ` (${change.label})`;
    switch (change.action) {
        case "pinned":
            return `pinned ${post} to slot ${String(change.toSlot)}${label}`;
        case "moved":
            return `moved ${post} from slot ${String(change.fromSlot)} to slot ${String(change.toSlot)}`;
        case "relabelled":
            return `changed the label of ${post} in slot ${String(change.toSlot)} to ${change.label ?? "none"}`;
        case "unpinned":
            return `unpinned ${post} from slot ${String(change.fromSlot)}`;
    }
}

function describePinChange(change: PinChange): string {
    const unpinned = change.unpinned === undefined ? "" : `; Reddit unpinned ${quoted(change.unpinned.title)}`;
    return `u/${change.moderator} ${describePinAction(change)}${unpinned}`;
}

/** The changed settings of a thread change in moderators' words, each once: "title, comment cap". */
export function describeFieldNames(fields: readonly FieldChange[]): string {
    return [...new Set(fields.map((field: FieldChange): string => FIELD_NAMES[field.field] ?? field.field))].join(", ");
}

function describeThreadEntry(change: ThreadEntry): string {
    const thread = `${change.action} thread config ${change.configName}`;
    const settings = describeFieldNames(
        change.fields.filter((field: FieldChange): boolean => field.field !== "enabled"),
    );
    switch (change.action) {
        case "changed":
            return settings === "" ? thread : `${thread}: ${settings}`;
        case "paused":
        case "resumed":
            return settings === "" ? thread : `${thread}, and changed its ${settings}`;
        case "added":
        case "deleted":
            return thread;
    }
}

/** A replacement's groups, leaving out empty ones: "added a, b; deleted c". */
function describeGroups(change: ReplaceEntry): string {
    const groups: readonly (readonly [string, readonly string[]])[] = [
        ["added", change.added],
        ["changed", change.changed],
        ["deleted", change.deleted],
        ["paused", change.paused],
        ["resumed", change.resumed],
    ];
    return groups
        .filter(([, names]: readonly [string, readonly string[]]): boolean => names.length > 0)
        .map(([what, names]: readonly [string, readonly string[]]): string => `${what} ${names.join(", ")}`)
        .join("; ");
}

function describeReplaceEntry(change: ReplaceEntry): string {
    const who = change.moderator === undefined ? APP_NAME : `u/${change.moderator}`;
    const groups = describeGroups(change);
    const listed = groups === "" ? "" : `: ${groups}`;
    switch (change.source) {
        case "restore":
            return `${who} restored ${String(change.added.length)} ${change.added.length === 1 ? "thread config" : "thread configs"} from the backup page`;
        case "import":
            return `${who} imported thread configs${listed}`;
        case "configPage":
            return `${who} applied stickymgr/config revision ${String(change.revisionId)}${listed}`;
    }
}

function describeWhat(change: Change): string {
    switch (change.kind) {
        case "pin":
            return describePinChange(change);
        case "thread":
            return `u/${change.moderator} ${describeThreadEntry(change)}`;
        case "replace":
            return describeReplaceEntry(change);
        case "move":
            return `${APP_NAME} moved the thread configs from stickymgr/config to Sticky Manager threads`;
        case "ownText":
            return `u/${change.moderator} set the text of ${change.configName}'s live post ${quoted(change.post.title)}`;
    }
}

/** One change: when, who, and what. */
export function describeChange(change: Change): string {
    return `${formatUtc(change.at)}, ${describeWhat(change)}.`;
}

/** The latest changes, newest first, one a line; or that there are none, or that they could not be read. */
export function describeChanges(changes: readonly Change[] | "unreadable"): string {
    if (changes === "unreadable") {
        return "Could not read the change history.";
    }

    return changes.length === 0 ? "No changes yet." : changes.map(describeChange).join("\n");
}
