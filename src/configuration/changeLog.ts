import { describeReplaceGroups } from "../changes/index.js";
import type { ReplaceEntry, ThreadEntry } from "../changes/index.js";
import type { ChangeEffects } from "./domain/changeEntry.js";
import type { ChangePlan } from "./domain/threadChange.js";
import { describeFields } from "./fieldNames.js";

// The log line for a saved change to the thread configs: who, what, and what followed it.

/** Who the logs name for a change no moderator made. */
const APP_NAME = "Sticky Manager";

type Planned = Extract<ChangePlan, Readonly<{ kind: "planned" }>>;

/** What followed a thread change, for its log line. */
function describeFollowing(configName: string, effects: ChangeEffects): string {
    if (effects.refresh.includes(configName)) {
        return "requested its refresh";
    }

    if (effects.stop.includes(configName)) {
        return "stopped its refreshes";
    }

    return effects.forget.includes(configName) ? "its live post stays as it is" : "it stays paused";
}

function describeThreadSaved(entry: ThreadEntry, effects: ChangeEffects): string {
    const fields = entry.action === "changed" ? describeFields(entry.fields.map((field): string => field.field)) : "";
    const what = `u/${entry.moderator} ${entry.action} thread config ${entry.configName}`;
    return `${what}${fields === "" ? "" : `: ${fields}`}; ${describeFollowing(entry.configName, effects)}.`;
}

function describeReplaceSaved(entry: ReplaceEntry): string {
    const who = entry.moderator === undefined ? APP_NAME : `u/${entry.moderator}`;
    const groups = describeReplaceGroups(entry);
    const listed = groups === "" ? "" : `: ${groups}`;
    switch (entry.source) {
        case "restore":
            return `${who} restored ${String(entry.added.length)} thread configs from the backup page.`;
        case "import":
            return `${who} imported thread configs${listed}.`;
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
            return `Saved a ${plan.entry.kind} change.`;
    }
}
