import type { ReplaceEntry } from "./changes/index.js";
import { describeFields, describeListProblem } from "./configuration/index.js";
import type { ChangedThread, ImportSummary, ListProblem, ThreadConfig } from "./configuration/index.js";
import { cut } from "./statusText.js";

// The import forms' wording, in CONTEXT.md's terms: what an import would do, and its toasts and notices.

export const PASTE_REQUIRED_HELP = "Paste the thread configs, or choose a backup revision.";
export const UNKNOWN_REVISION_HELP = "That revision is no longer among the backup page's last 25. Choose another.";
export const TEXT_CHANGED_NOTICE = "The text changed: this is what it would do now.";
export const LIST_CHANGED_NOTICE = "The threads changed since this summary: this is what it would do now.";
export const NOTHING_IMPORTED = "Imported thread configs: nothing changed.";
/** How the summary names a backup revision the backup page no longer lists. */
export const EARLIER_BACKUP_LABEL = "An earlier backup";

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
            : [
                  "It cannot be imported:",
                  ...summary.problems.map((problem: ListProblem): string => cut(describeListProblem(problem))),
              ]),
    ];
    return lines.length === 0 ? "It changes nothing." : lines.join("\n");
}
