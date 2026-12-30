import type { ReplaceEntry } from "../../../changes/views.js";
import { describeFields, describeListProblem, lifecycleOf } from "../../../configuration/views.js";
import type {
    ChangedThread,
    ImportSummary,
    ListProblem,
    ThreadConfig,
    ThreadLifecycle,
} from "../../../configuration/views.js";
import { cut, formatMonthly } from "../../shared/displayText.js";

// The import forms' wording, in CONTEXT.md's terms: what an import would do, and its toasts and notices.

export const PASTE_REQUIRED_HELP = "Paste the thread configs, or choose a backup revision.";
export const UNKNOWN_REVISION_HELP = "That revision is no longer among the backup page's last 25. Choose another.";
export const TEXT_CHANGED_NOTICE = "The text changed: this is what it would do now.";
export const LIST_CHANGED_NOTICE = "The threads changed since this summary: this is what it would do now.";
export const NOTHING_IMPORTED = "Imported thread configs: nothing changed.";

/** An import's summary, as the summary form shows it. */
export type SummarisedImport = Extract<ImportSummary, Readonly<{ kind: "summary" }>>;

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
    return parts.length === 0 ? NOTHING_IMPORTED : `Imported thread configs: ${parts.join(", ")}.`;
}

/** An added thread's line, by the lifecycle it is added in. */
function describeAdded(name: string, lifecycle: ThreadLifecycle | undefined): string {
    switch (lifecycle) {
        case "running":
            return `Adds ${name}, running: publishes a new live post.`;
        case "ended":
            return `Adds ${name}, ended.`;
        case "paused":
        case undefined:
            return `Adds ${name}, paused.`;
    }
}

function monthlyText(config: ThreadConfig | undefined): string {
    return config?.frequency === "monthly" && config.monthly != null && config.postTime != null
        ? ` ${formatMonthly(config.monthly, config.postTime)}.`
        : "";
}

function changedLines(thread: ChangedThread, config: ThreadConfig | undefined): string[] {
    const fields =
        thread.restart === true ? thread.fields.filter((field: string): boolean => field !== "ended") : thread.fields;
    return fields.length === 0
        ? []
        : [`Changes ${thread.configName}: ${describeFields(fields)}.${monthlyText(config)}`];
}

/** What an import would do, one line per thread by name, then what would refuse it. */
export function describeImportSummary(summary: SummarisedImport): string {
    const { diff } = summary;
    const configs = new Map(
        summary.configs.map((config: ThreadConfig): [string, ThreadConfig] => [config.name, config]),
    );
    const restarts = new Set(
        summary.changedFields
            .filter((thread: ChangedThread): boolean => thread.restart === true)
            .map((thread: ChangedThread): string => thread.configName),
    );
    const lines = [
        ...(summary.replacesUnreadable ? ["It replaces the stored thread configs, which can't be read."] : []),
        ...diff.added.map((name: string): string => {
            const config = configs.get(name);
            return describeAdded(name, config === undefined ? undefined : lifecycleOf(config)) + monthlyText(config);
        }),
        ...summary.changedFields.flatMap((thread: ChangedThread): string[] =>
            changedLines(thread, configs.get(thread.configName)),
        ),
        ...diff.deleted.map((name: string): string => `Deletes ${name} and leaves any existing post unchanged.`),
        ...diff.paused.map((name: string): string => `Pauses ${name} and leaves any existing post unchanged.`),
        ...diff.resumed.map((name: string): string =>
            restarts.has(name) ? `Starts ${name} again with a new live post.` : `Resumes ${name}.`,
        ),
        ...(summary.problems.length === 0
            ? []
            : [
                  "It cannot be imported:",
                  ...summary.problems.map((problem: ListProblem): string => cut(describeListProblem(problem))),
              ]),
    ];
    return lines.length === 0 ? "It changes nothing." : lines.join("\n");
}
