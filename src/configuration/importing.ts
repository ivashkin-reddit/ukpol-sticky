import { listBackupRevisions } from "./backup.js";
import { MAX_PASTE_LENGTH } from "./domain/backupFormat.js";
import { changedThreads, diffLists } from "./domain/changeEntry.js";
import type { ChangedThread, ListDiff } from "./domain/changeEntry.js";
import { fingerprint } from "./domain/fingerprint.js";
import type { ListProblem } from "./domain/listProblems.js";
import { planChange } from "./domain/threadChange.js";
import type { ThreadConfig } from "./domain/threadConfig.js";
import { readThreadConfigsText } from "./domain/threadConfigsText.js";
import type { ConfigPageProblem } from "./domain/threadConfigsText.js";
import { withoutUnset } from "./domain/withoutUnset.js";
import type { BackupRevision, ConfigurationPorts } from "./ports.js";

// Import: thread configs as YAML in the backup page's format, pasted or from one of the backup page's revisions,
// summarised against the stored list before anything is replaced. The replacement itself goes through the change path.

export type ImportSource =
    Readonly<{ kind: "paste"; text: string }> | Readonly<{ kind: "revision"; revisionId: string }>;

export type ImportSummary =
    | Readonly<{
          kind: "summary";
          configs: readonly ThreadConfig[];
          diff: ListDiff;
          /** The fields each thread in `diff.changed` would change. */
          changedFields: readonly ChangedThread[];
          /** What would refuse the import: it is saved only without any. */
          problems: readonly ListProblem[];
          /** The stored list's fingerprint as summarised: "Replace all" is refused if the list changed since. */
          listFingerprint: string;
          /** The imported text's fingerprint: "Replace all" is refused if the text changed since. */
          textFingerprint: string;
          replacesUnreadable: boolean;
      }>
    | Readonly<{ kind: "tooLong"; length: number }>
    | Readonly<{ kind: "unknownRevision" }>
    | Readonly<{ kind: "unreadableText"; problem: ConfigPageProblem }>;

export type ImportPorts = Pick<ConfigurationPorts, "backupPage" | "threadConfigStore">;

/** The source's text; a revision only when the backup page lists it, so a request can name no other page or revision. */
async function readSource(source: ImportSource, ports: ImportPorts): Promise<string | undefined> {
    if (source.kind === "paste") {
        return source.text;
    }

    const listed = await listBackupRevisions(ports);
    if (!listed.some((revision: BackupRevision): boolean => revision.revisionId === source.revisionId)) {
        return undefined;
    }

    return (await ports.backupPage.read(source.revisionId))?.content;
}

/** What replacing the stored list with `configs`, read from `text`, would do, and what would refuse it. */
async function summarise(
    configs: readonly ThreadConfig[],
    text: string,
    ports: ImportPorts,
): Promise<Extract<ImportSummary, Readonly<{ kind: "summary" }>>> {
    const { list, listFingerprint } = await ports.threadConfigStore.read();
    const current = list.kind === "readable" ? list.configs : [];
    const plan = planChange(
        current,
        { kind: "replace", configs, source: "import", revisionId: undefined },
        { at: new Date(), moderator: undefined },
    );
    // Compared as the change would store them, so a thread written another way that means the same is no change.
    const [before, after] = [current.map(withoutUnset), configs.map(withoutUnset)];
    return {
        kind: "summary",
        configs,
        diff: diffLists(before, after),
        changedFields: changedThreads(before, after),
        problems: plan.kind === "refused" ? plan.problems : [],
        listFingerprint,
        textFingerprint: fingerprint(text),
        replacesUnreadable: list.kind === "unreadable",
    };
}

/** What importing `source` would do to the stored list, and what would refuse it; nothing is changed. */
export async function describeImport(source: ImportSource, ports: ImportPorts): Promise<ImportSummary> {
    // Checked before parsing: a paste is read in full only within the backup page's own limit.
    if (source.kind === "paste" && source.text.length > MAX_PASTE_LENGTH) {
        return { kind: "tooLong", length: source.text.length };
    }

    const text = await readSource(source, ports);
    if (text === undefined) {
        return { kind: "unknownRevision" };
    }

    const read = readThreadConfigsText(text);
    return read.kind === "invalid"
        ? { kind: "unreadableText", problem: read.problem }
        : await summarise(read.configs, text, ports);
}
