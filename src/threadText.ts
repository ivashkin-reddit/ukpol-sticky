import type { Change, ReplaceEntry, ThreadEntry } from "./changes/index.js";
import { describeFields, describeListProblem, getPin, MAX_RUNNING } from "./configuration/index.js";
import type { ChangedThread, ImportSummary, ThreadConfig } from "./configuration/index.js";
import type { LivePostView, OwnTextRecord } from "./rotation/index.js";
import { formatUtc } from "./statusText.js";

// The threads forms' wording, in CONTEXT.md's terms: toasts, notices and the lines that describe a thread.

export const PERMISSION_TOAST =
    "Managing threads with Sticky Manager needs the Everything or Posts moderator permission.";
export const BUSY_TOAST = "Sticky Manager is busy with other changes. Try again.";
export const NOTHING_TO_CHANGE = "Nothing to change.";
export const NO_THREADS = "No managed threads yet.";
export const UNREADABLE_NOTICE =
    "Sticky Manager can't read its stored thread configs. Restore the latest backup with Import.";

/** Who the forms name for a change no moderator made. */
const APP_NAME = "Sticky Manager";

export function notModeratorToast(subredditName: string): string {
    return `Only moderators of r/${subredditName} can manage threads with Sticky Manager.`;
}

export function rotatingToast(configName: string): string {
    return `${configName} is rotating. Save again in a moment.`;
}

export function deletedToast(configName: string): string {
    return `Deleted ${configName}. Its live post stays pinned and open.`;
}

export function keptToast(configName: string): string {
    return `Kept ${configName}.`;
}

export function ownTextToast(configName: string): string {
    return `Set the text of ${configName}'s live post. Refreshes keep it until the next rotation.`;
}

function changedFields(entry: ThreadEntry): string {
    return describeFields(entry.fields.map((field): string => field.field));
}

/** The toast after a saved thread change; `running` says whether the thread runs after it. */
export function savedToast(entry: ThreadEntry, running: boolean): string {
    switch (entry.action) {
        case "added":
            return running
                ? `Added ${entry.configName}; its first live post appears in a few seconds.`
                : `Added ${entry.configName}, paused.`;
        case "paused":
            return `Paused ${entry.configName}. Its live post stays pinned and open.`;
        case "resumed":
            return `Resumed ${entry.configName}. Its live post updates in a few seconds.`;
        case "deleted":
            return deletedToast(entry.configName);
        case "changed":
            return running
                ? `Saved ${entry.configName}: ${changedFields(entry)}. Its live post updates in a few seconds.`
                : `Saved ${entry.configName}: ${changedFields(entry)}. It applies when the thread resumes.`;
    }
}

/** The toast after an import: how many threads each group holds. */
export function importedToast(entry: ReplaceEntry): string {
    const groups: readonly (readonly [string, number])[] = [
        ["added", entry.added.length],
        ["changed", entry.changed.length],
        ["deleted", entry.deleted.length],
        ["paused", entry.paused.length],
        ["resumed", entry.resumed.length],
    ];
    const parts = groups
        .filter(([, count]: readonly [string, number]): boolean => count > 0)
        .map(([what, count]: readonly [string, number]): string => `${what} ${String(count)}`);
    return `Imported thread configs: ${parts.length === 0 ? "nothing changed" : parts.join(", ")}.`;
}

function describeReplacement(entry: ReplaceEntry): string {
    switch (entry.source) {
        case "import":
            return "imported thread configs";
        case "restore":
            return "restored the thread configs";
        case "configPage":
            return "applied stickymgr/config";
    }
}

/** What a change that names a thread did to it, as a conflict notice says it. */
function describeChangeTo(change: Change): string {
    switch (change.kind) {
        case "thread":
            return `${change.action} ${change.configName}`;
        case "ownText":
            return `set the text of ${change.configName}'s live post`;
        case "replace":
            return describeReplacement(change);
        case "move":
        case "pin":
            return "changed this thread";
    }
}

function describeWho(change: Change): string {
    return "moderator" in change && change.moderator !== undefined ? `u/${change.moderator}` : APP_NAME;
}

/** The notice a form shows again with when another change landed since it was opened. */
export function describeConflict(lastChange: Change | undefined): string {
    const tail = "since you opened it. Your values are below; save again to apply them.";
    if (lastChange === undefined) {
        return `Another moderator changed this thread ${tail}`;
    }

    return `${describeWho(lastChange)} ${describeChangeTo(lastChange)} at ${formatUtc(lastChange.at)} ${tail}`;
}

/** How many threads run, against the limit: "8 of 10 running." */
export function describeRunning(configs: readonly ThreadConfig[]): string {
    const running = configs.filter((config: ThreadConfig): boolean => config.enabled).length;
    return running > MAX_RUNNING
        ? `${String(running)} running; at most ${String(MAX_RUNNING)} can run. Pause or delete ${String(running - MAX_RUNNING)}.`
        : `${String(running)} of ${String(MAX_RUNNING)} running.`;
}

function describeSchedule(config: ThreadConfig): string {
    if (config.frequency === undefined) {
        return "at its comment cap";
    }

    const day =
        config.frequency === "daily"
            ? "daily"
            : `${config.frequency.slice(0, 1).toUpperCase()}${config.frequency.slice(1)}`;
    return `${day} ${config.postTime ?? ""} UTC`;
}

function describePin(config: ThreadConfig): string {
    const pin = getPin(config);
    switch (pin.kind) {
        case "slot":
            return `slot ${String(pin.slot)}`;
        case "keepSlot":
            return "keeps its slot";
        case "none":
            return "not pinned";
    }
}

/** One line of the threads form: "regular-mt: running, Sundays 16:00 UTC, slot 1" or "wc-01: paused". */
export function describeThreadLine(config: ThreadConfig): string {
    return config.enabled
        ? `${config.name}: running, ${describeSchedule(config)}, ${describePin(config)}`
        : `${config.name}: paused`;
}

/** Who set a live post's own text, and when. */
export function describeOwnText(record: OwnTextRecord): string {
    return `has its own text (u/${record.moderator}, ${formatUtc(record.at)})`;
}

/** An import's summary, as the summary form shows it. */
export type SummarisedImport = Extract<ImportSummary, Readonly<{ kind: "summary" }>>;

/** What an import would do, one line per thread by name, then what would refuse it. */
export function describeImportSummary(summary: SummarisedImport): string {
    const { diff } = summary;
    const running = new Set(
        summary.configs.filter((config: ThreadConfig): boolean => config.enabled).map(({ name }): string => name),
    );
    const lines = [
        ...(summary.replacesUnreadable ? ["It replaces the stored thread configs, which can't be read."] : []),
        ...diff.added.map((name: string): string =>
            running.has(name) ? `Adds ${name}, running: publishes a new live post.` : `Adds ${name}, paused.`,
        ),
        ...summary.changedFields.map(
            (thread: ChangedThread): string => `Changes ${thread.configName}: ${describeFields(thread.fields)}.`,
        ),
        ...diff.deleted.map((name: string): string => `Deletes ${name}: its live post stays pinned and open.`),
        ...diff.paused.map((name: string): string => `Pauses ${name}: its live post stays pinned and open.`),
        ...diff.resumed.map((name: string): string => `Resumes ${name}.`),
        ...(summary.problems.length === 0
            ? []
            : ["It cannot be imported:", ...summary.problems.map(describeListProblem)]),
    ];
    return lines.length === 0 ? "It changes nothing." : lines.join("\n");
}

/** The thread form's first line: whether the thread runs, and its live post. */
export function describeLivePost(view: LivePostView | undefined, config: ThreadConfig): string {
    const state = config.enabled ? "Running." : "Paused. Its live post stays pinned and open until it resumes.";
    if (view === undefined) {
        return config.enabled
            ? "Running. It has no live post yet: one is published at its next refresh."
            : "Paused. It has no live post.";
    }

    const ownText = view.ownText === undefined ? "" : ` It ${describeOwnText(view.ownText)}.`;
    return `${state} Live post: "${view.title}", ${String(view.numberOfComments)} of ${String(config.maxComments)} comments.${ownText}`;
}
