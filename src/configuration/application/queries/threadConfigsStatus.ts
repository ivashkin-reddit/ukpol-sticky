import { fingerprint } from "../../domain/fingerprint.js";
import type { ListProblem } from "../../domain/listProblems.js";
import type { BackupStateView, ConfigurationPorts, StoredList } from "../../ports.js";
import { listProblems } from "../evaluate.js";

// The thread configs as the status shows them: the stored list, the problems it holds, and whether the backup page
// holds it. It only reads: it stores nothing and alerts no one.

/**
 * The backup page against the stored list: holding it, or behind it (failing, or not yet written since the last
 * change); only when it was last saved, while the stored list cannot be read.
 */
export type BackupStatus =
    | Readonly<{ kind: "behind"; failedAt: Date | undefined }>
    | Readonly<{ kind: "current"; savedAt: Date | undefined }>
    | Readonly<{ kind: "saved"; savedAt: Date | undefined }>;

export interface ThreadConfigsStatus {
    readonly list: StoredList;
    /** What the list holds that a change would be refused for, such as more than ten running after the upgrade. */
    readonly problems: readonly ListProblem[];
    readonly backup: BackupStatus;
}

/** Whether the backup page holds the stored list, judged as the backup's write judges it: by the list's fingerprint. */
function describeBackup(list: StoredList, state: BackupStateView): BackupStatus {
    if (list.kind === "unreadable") {
        return { kind: "saved", savedAt: state.savedAt };
    }

    const configs = list.kind === "readable" ? list.configs : [];
    return state.fingerprint === fingerprint(configs)
        ? { kind: "current", savedAt: state.savedAt }
        : { kind: "behind", failedAt: state.failedAt };
}

export async function getThreadConfigsStatus(
    ports: Readonly<{
        threadConfigStore: Pick<ConfigurationPorts["threadConfigStore"], "read">;
        backupState: Pick<ConfigurationPorts["backupState"], "read">;
    }>,
): Promise<ThreadConfigsStatus> {
    const [{ list }, backup] = await Promise.all([ports.threadConfigStore.read(), ports.backupState.read()]);
    return {
        list,
        problems: list.kind === "readable" ? listProblems(list.configs) : [],
        backup: describeBackup(list, backup),
    };
}
