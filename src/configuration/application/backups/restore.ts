import { BACKUP_SIGNATURE } from "../../codecs/backupFormat.js";
import type { ConfigurationPorts } from "../../ports.js";

export type RecoveryState =
    | Readonly<{ kind: "stored" | "new" | "unavailable" | "unrecognised" }>
    | Readonly<{ kind: "review"; revisionId: string; listFingerprint: string }>;

type RecoveryReads = Readonly<{
    backupPage: Pick<ConfigurationPorts["backupPage"], "read">;
    threadConfigStore: Pick<ConfigurationPorts["threadConfigStore"], "read">;
}>;
async function inspectPage(ports: Pick<RecoveryReads, "backupPage">, listFingerprint: string): Promise<RecoveryState> {
    try {
        const page = await ports.backupPage.read();
        if (page === undefined) {
            return { kind: "new" };
        }
        if (page.content.split("\n", 1)[0]?.trim() !== BACKUP_SIGNATURE) {
            return { kind: "unrecognised" };
        }
        return { kind: "review", revisionId: page.revisionId, listFingerprint };
    } catch {
        console.warn("Could not check the backup page. Retry before creating any threads.");
        return { kind: "unavailable" };
    }
}

/** An empty saved list is intentional. Only an absent list needs a decision about a surviving wiki page. */
export async function inspectRecovery(ports: RecoveryReads): Promise<RecoveryState> {
    const { list, listFingerprint } = await ports.threadConfigStore.read();
    if (list.kind !== "absent") {
        return { kind: "stored" };
    }
    return await inspectPage(ports, listFingerprint);
}
