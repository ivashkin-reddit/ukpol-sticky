import { BACKUP_SIGNATURE, MAX_PASTE_LENGTH } from "../../codecs/backupFormat.js";
import { readThreadConfigsText } from "../../codecs/threadConfigsText.js";
import type { ConfigPageProblem } from "../../codecs/threadConfigsText.js";
import { changedThreads, diffLists } from "../../domain/changeEntry.js";
import type { ChangedThread, ListDiff } from "../../domain/changeEntry.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ListProblem } from "../../domain/listProblems.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { withoutUnset } from "../../domain/withoutUnset.js";
import type { ConfigurationPorts } from "../../ports.js";
import { planChange } from "../evaluate.js";
import { listBackupRevisions } from "./backup.js";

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
          /** The reason from the same listing that admitted the revision. Absent for a paste. */
          revisionReason?: string;
          matchesStored: boolean;
          replacesUnreadable: boolean;
      }>
    | Readonly<{ kind: "emptyRecovery" }>
    | Readonly<{ kind: "setupRevision" }>
    | Readonly<{ kind: "tooLong"; length: number }>
    | Readonly<{ kind: "unknownRevision" }>
    | Readonly<{ kind: "unreadableText"; problem: ConfigPageProblem }>;

export interface ImportPorts {
    readonly now: ConfigurationPorts["now"];
    readonly backupPage: Pick<ConfigurationPorts["backupPage"], "read" | "revisions">;
    readonly threadConfigStore: Pick<ConfigurationPorts["threadConfigStore"], "read">;
}

type ImportContent = Readonly<{ text: string; revisionReason?: string }>;

/** The source's text, from a revision only when the backup page lists it. */
async function readSource(source: ImportSource, ports: ImportPorts): Promise<ImportContent | undefined> {
    if (source.kind === "paste") {
        return { text: source.text };
    }

    const listed = await listBackupRevisions(ports);
    const revision = listed.find((candidate): boolean => candidate.revisionId === source.revisionId);
    if (revision === undefined) {
        return undefined;
    }

    const page = await ports.backupPage.read(revision.revisionId);
    return page === undefined ? undefined : { text: page.content, revisionReason: revision.reason };
}

/** What replacing the stored list with `configs`, read from `text`, would do, and what would refuse it. */
async function summarise(
    configs: readonly ThreadConfig[],
    content: ImportContent,
    ports: ImportPorts,
): Promise<ImportSummary> {
    const { list, listFingerprint } = await ports.threadConfigStore.read();
    if (list.kind === "unreadable" && configs.length === 0) {
        return { kind: "emptyRecovery" };
    }
    const current = list.kind === "readable" ? list.configs : [];
    const plan = planChange(
        current,
        { kind: "replace", configs, source: "import", revisionId: undefined },
        { at: ports.now(), moderator: undefined },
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
        textFingerprint: fingerprint(content.text),
        ...(content.revisionReason === undefined ? {} : { revisionReason: content.revisionReason }),
        matchesStored: list.kind === "readable" && plan.kind === "unchanged",
        replacesUnreadable: list.kind === "unreadable",
    };
}

/** What importing `source` would do to the stored list, and what would refuse it; nothing is changed. */
export async function describeImport(source: ImportSource, ports: ImportPorts): Promise<ImportSummary> {
    // Checked before parsing: a paste is read in full only within the backup page's own limit.
    if (source.kind === "paste" && source.text.length > MAX_PASTE_LENGTH) {
        return { kind: "tooLong", length: source.text.length };
    }

    const content = await readSource(source, ports);
    if (content === undefined) {
        return { kind: "unknownRevision" };
    }

    // The setup revision used to share its label with the first backup. Even a deliberately empty
    // backup has a saved header and closing line. Check the content again on confirmation.
    if (content.text.trim() === BACKUP_SIGNATURE) {
        return { kind: "setupRevision" };
    }
    const read = readThreadConfigsText(content.text);
    return read.kind === "invalid"
        ? { kind: "unreadableText", problem: read.problem }
        : await summarise(read.configs, content, ports);
}
