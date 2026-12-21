import { describeEndingReason, describeReplaceGroups, describeThreadAction } from "../../changes/index.js";
import type { Change, ReplaceEntry, ThreadEntry } from "../../changes/index.js";
import type { ChangeEffects } from "../domain/changeEntry.js";
import type { ChangePlan } from "../domain/threadChange.js";
import { describeFields } from "./fieldNames.js";

// The log lines for a saved change to the thread configs: who, what, and what followed it; and why it asks for each
// refresh, which rotation's line for the request carries.

/** Who the logs name for a change no moderator made. */
const APP_NAME = "Sticky Manager";

type Planned = Extract<ChangePlan, Readonly<{ kind: "planned" }>>;

function nameOf(moderator: string | undefined): string {
    return moderator === undefined ? APP_NAME : `u/${moderator}`;
}

function describeReplaceReason(entry: ReplaceEntry): string {
    switch (entry.source) {
        case "pauseAll":
            return "all running threads were paused";
        case "restore":
            return "it was restored from the backup page";
        case "import":
            return `${nameOf(entry.moderator)} imported it`;
        case "configPage":
            return `it came from stickymgr/config revision ${String(entry.revisionId)}`;
    }
}

/**
 * Who changed `thread` and how, and why Sticky Manager ended it when it ended it on its own: "u/mod_user paused it",
 * "Sticky Manager ended thread config a: its age limit of 48 hours passed".
 */
function describeThreadChange(entry: ThreadEntry, thread: string): string {
    const reason = entry.endedBecause === undefined ? "" : `: ${describeEndingReason(entry.endedBecause)}`;
    return `${nameOf(entry.moderator)} ${describeThreadAction(entry.action, thread)}${reason}`;
}

/** Who or what asked for the refreshes a saved change requests, as its history entry records the change. */
export function describeRefreshReason(entry: Change): string {
    switch (entry.kind) {
        case "thread":
            return describeThreadChange(entry, "it");
        case "rotation":
            return `u/${entry.moderator} rotated it now`;
        case "replace":
            return describeReplaceReason(entry);
        case "move":
            return "the thread configs moved from stickymgr/config";
        case "ownText":
        case "pin":
            return `u/${entry.moderator} changed it`;
    }
}

/** What followed a thread change, for its log line. */
function describeFollowing(entry: ThreadEntry, effects: ChangeEffects): string {
    const { configName } = entry;
    if (effects.refresh.includes(configName)) {
        return "requested its refresh";
    }

    if (effects.stop.includes(configName)) {
        return "stopped its refreshes";
    }

    // Configuration does not know whether the thread has a live post; rotation's lines for its ending or its forgetting
    // name it. An ending's maker ends the live post itself, so the change requested no refresh.
    if (entry.action === "ended") {
        return "any live post it has is ended next";
    }

    return effects.forget.includes(configName) ? "any live post it had stays as it is" : "it stays paused";
}

/** The settings a thread change saved, as the change history words them: a pause or resume names its others too. */
function describeSettings(entry: ThreadEntry): string {
    const fields = describeFields(entry.fields.map((field): string => field.field));
    if (fields === "") {
        return "";
    }

    switch (entry.action) {
        case "changed":
            return `: ${fields}`;
        case "ended":
        case "paused":
        case "resumed":
        case "startedAgain":
        case "sunsetCancelled":
        case "sunsetSet":
            return `, and changed its ${fields}`;
        case "added":
        case "deleted":
            return "";
    }
}

function describeThreadSaved(entry: ThreadEntry, effects: ChangeEffects): string {
    const what = describeThreadChange(entry, `thread config ${entry.configName}`);
    return `${what}${describeSettings(entry)}; ${describeFollowing(entry, effects)}.`;
}

function describeReplaceSaved(entry: ReplaceEntry): string {
    const who = nameOf(entry.moderator);
    const groups = describeReplaceGroups(entry);
    const listed = groups === "" ? "" : `: ${groups}`;
    switch (entry.source) {
        case "restore":
            return `${who} restored ${String(entry.added.length)} thread configs from the backup page.`;
        case "import":
            return `${who} imported thread configs${listed}.`;
        case "pauseAll":
            return `${who} paused all running threads${listed}.`;
        case "configPage":
            return `${who} applied stickymgr/config revision ${String(entry.revisionId)}${listed}.`;
    }
}

/** The log line for a saved change: who, what, and what followed. */
export function describeSaved(plan: Planned): string {
    switch (plan.entry.kind) {
        case "thread":
            return describeThreadSaved(plan.entry, plan.effects);
        case "replace":
            return describeReplaceSaved(plan.entry);
        case "move":
        case "ownText":
        case "pin":
        case "rotation":
            return `Saved a ${plan.entry.kind} change.`;
    }
}
