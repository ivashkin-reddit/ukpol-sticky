import { describeEndingReason, describeReplaceGroups, describeThreadAction } from "../../changes/views.js";
import type { Change, FieldChange, PinChange, RecordedPost, ReplaceEntry, ThreadEntry } from "../../changes/views.js";
import { describeFields } from "../../configuration/views.js";
import { formatUtc } from "../shared/displayText.js";

// The change history's wording, in CONTEXT.md's terms: one line a change, for the status and the forms.

/** The most of a post title one change shows: five changes share a field. */
const MAX_CHANGE_TITLE = 80;

/** Who made a change no moderator made, as a restore and the upgrade are. */
const APP_NAME = "Sticky Manager";

function quoted(title: string): string {
    return `"${title.length > MAX_CHANGE_TITLE ? `${title.slice(0, MAX_CHANGE_TITLE - 1)}…` : title}"`;
}

function describePost(post: RecordedPost, configName = post.configName): string {
    if ("title" in post) {
        return quoted(post.title);
    }

    return configName === undefined ? `[deleted post ${post.id}]` : `${configName} (${post.id})`;
}

function describePinAction(change: PinChange): string {
    const post = describePost(change.post);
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
    const unpinned = change.unpinned === undefined ? "" : `; Reddit unpinned ${describePost(change.unpinned)}`;
    return `u/${change.moderator} ${describePinAction(change)}${unpinned}`;
}

function describeThreadEntry(change: ThreadEntry): string {
    const reason = change.endedBecause === undefined ? "" : `: ${describeEndingReason(change.endedBecause)}`;
    const thread = `${describeThreadAction(change.action, `thread config ${change.configName}`)}${reason}`;
    const settings = describeFields(
        change.fields
            .filter((field: FieldChange): boolean => field.field !== "enabled")
            .map((field: FieldChange): string => field.field),
    );
    switch (change.action) {
        case "changed":
            return settings === "" ? thread : `${thread}: ${settings}`;
        case "ended":
        case "paused":
        case "resumed":
        case "startedAgain":
        case "sunsetCancelled":
        case "sunsetSet":
            return settings === "" ? thread : `${thread}, and changed its ${settings}`;
        case "added":
        case "deleted":
            return thread;
    }
}

function describeReplaceEntry(change: ReplaceEntry): string {
    const who = change.moderator === undefined ? APP_NAME : `u/${change.moderator}`;
    const groups = describeReplaceGroups(change);
    const listed = groups === "" ? "" : `: ${groups}`;
    switch (change.source) {
        case "restore":
            return `${who} restored ${String(change.added.length)} ${change.added.length === 1 ? "thread config" : "thread configs"} from the backup page`;
        case "pauseAll":
            return `${who} paused all running threads${listed}`;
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
            return `${change.moderator === undefined ? APP_NAME : `u/${change.moderator}`} ${describeThreadEntry(change)}`;
        case "rotation":
            return `u/${change.moderator} rotated thread config ${change.configName} now: ${describePost(change.published, change.configName)} replaced ${describePost(change.retired, change.configName)}`;
        case "replace":
            return describeReplaceEntry(change);
        case "move":
            return `${APP_NAME} moved the thread configs from stickymgr/config to Sticky Manager threads`;
        case "ownText": {
            const post =
                "title" in change.post
                    ? `${change.configName}'s live post ${quoted(change.post.title)}`
                    : describePost(change.post, change.configName);
            return `u/${change.moderator} set the text of ${post}`;
        }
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
