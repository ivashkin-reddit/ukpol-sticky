import { describeThreadAction } from "../../../changes/index.js";
import type { Change, ReplaceEntry, ThreadEntry } from "../../../changes/index.js";
import { failureKind } from "../../../diagnostics/index.js";
import { alertOnce } from "../../../notifications/index.js";
import { BACKUP_PAGE, backupReason, formatSavedAt, writeBackupPage } from "../../codecs/backupFormat.js";
import type { BackupHeader } from "../../codecs/backupFormat.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { BackupRevision, ConfigurationPorts } from "../../ports.js";
import { describeFields } from "../fieldNames.js";

// The backup page: after every change, and hourly while it is behind, the whole stored list is written to the wiki.

export type BackupPorts = Pick<
    ConfigurationPorts,
    "backupPage" | "backupState" | "changeHistory" | "threadConfigStore"
>;
export type CatchUpPorts = BackupPorts & Pick<ConfigurationPorts, "backupFailureAlert" | "notifyModerators">;
export type BackupOutcome = "busy" | "current" | "failed" | "unreadable" | "written";

/** Who the backup names for a change no moderator made. */
const APP_NAME = "Sticky Manager";
// A holder writes again when the list changed during its write, up to this many writes in all.
const MAX_WRITES = 3;
/** How many of the backup page's revisions Import lists. */
export const LISTED_REVISIONS = 25;

type ListChange = Extract<Change, Readonly<{ kind: "move" | "replace" | "thread" }>>;

function isListChange(change: Change): change is ListChange {
    return change.kind === "move" || change.kind === "replace" || change.kind === "thread";
}

function describeThreadEntry(change: ThreadEntry): string {
    const fields = describeFields(change.fields.map((field): string => field.field));
    return change.action === "changed" && fields !== ""
        ? `changed ${change.configName} (${fields})`
        : describeThreadAction(change.action, change.configName);
}

function describeReplaceEntry(change: ReplaceEntry): string {
    switch (change.source) {
        case "pauseAll":
            return "paused all running threads";
        case "import":
            return "imported thread configs";
        case "restore":
            return "restored the thread configs from the backup page";
        case "configPage":
            return `applied stickymgr/config revision ${change.revisionId ?? "unknown"}`;
    }
}

function describeForBackup(change: ListChange | undefined): string {
    switch (change?.kind) {
        case "thread":
            return describeThreadEntry(change);
        case "replace":
            return describeReplaceEntry(change);
        case "move":
            return "moved the thread configs from stickymgr/config";
        case undefined:
            return "saved the thread configs";
    }
}

function moderatorOf(change: ListChange | undefined): string | undefined {
    return change === undefined || change.kind === "move" ? undefined : change.moderator;
}

/** The backup's header: when, and the latest change to the list, by whom. */
function headerOf(changes: readonly Change[], now: Date): BackupHeader {
    const [latest] = changes
        .filter(isListChange)
        .toSorted((first: ListChange, second: ListChange): number => second.at.getTime() - first.at.getTime());
    const moderator = moderatorOf(latest);
    return { savedAt: now, by: moderator === undefined ? APP_NAME : "a moderator", what: describeForBackup(latest) };
}

/** Whether the backup page already holds `configs`, as its state records. */
async function isOnPage(ports: BackupPorts, configs: readonly ThreadConfig[]): Promise<boolean> {
    return (await ports.backupState.read()).fingerprint === fingerprint(configs);
}

/** Writes `configs` to the page, with the latest change in its header, and records them as written. */
async function writeList(ports: BackupPorts, configs: readonly ThreadConfig[], now: Date): Promise<void> {
    const header = headerOf(await ports.changeHistory.all(), now);
    const page = writeBackupPage(configs, header);
    // A wiki write can succeed even when its acknowledgement is lost. A subsequent edit can
    // restore the previous settings, so their old fingerprint cannot remain evidence of the page.
    await ports.backupState.invalidate();
    await ports.backupPage.write(page, backupReason(header));
    await ports.backupState.recordWritten(fingerprint(configs), now);
    console.log(
        `Wrote the backup page (${String(configs.length)} thread configs, ${page.length.toLocaleString("en")} characters): ${backupReason(header)}.`,
    );
}

/** One write, unless the page already holds the stored list; an absent list writes nothing. */
async function writeOnce(ports: BackupPorts, now: Date): Promise<"current" | "unreadable" | "written"> {
    const { list } = await ports.threadConfigStore.read();
    if (list.kind === "unreadable") {
        console.error(`Did not write the backup page: the stored thread configs cannot be read (${list.reason}).`);
        return "unreadable";
    }

    // A fresh install has nothing to back up, and must not overwrite a backup page a failed restore left.
    if (list.kind === "absent" || (await isOnPage(ports, list.configs))) {
        return "current";
    }

    await writeList(ports, list.configs, now);
    return "written";
}

/** Writes until the page holds the list as stored now, as another change may store a new one during a write. */
async function writeUntilCurrent(ports: BackupPorts, now: Date, writesLeft: number): Promise<BackupOutcome> {
    const outcome = await writeOnce(ports, now);
    if (outcome !== "written" || writesLeft <= 1) {
        return outcome;
    }

    const next = await writeUntilCurrent(ports, now, writesLeft - 1);
    return next === "current" ? "written" : next;
}

/**
 * Writes the stored list to the backup page, holding the backup lock so two writes cannot land out of order; the holder
 * reads the list again after writing and writes again if it changed. A held lock leaves the work to its holder or the
 * hourly check. A failure is recorded and logged, not thrown: the change that asked for it is already saved.
 */
export async function writeBackup(ports: BackupPorts, now: Date): Promise<BackupOutcome> {
    if (!(await ports.backupState.tryLock())) {
        console.log("Left the backup page to the write already under way.");
        return "busy";
    }

    try {
        return await writeUntilCurrent(ports, now, MAX_WRITES);
    } catch (error: unknown) {
        console.error("Could not write the backup page; the hourly check retries it:", failureKind(error));
        await ports.backupState.recordFailure(now);
        return "failed";
    } finally {
        await ports.backupState.unlock();
    }
}

/** The alert that the backup page has been behind since `failedAt`. */
async function alertBehind(ports: CatchUpPorts, failedAt: Date): Promise<void> {
    await alertOnce(
        { latch: ports.backupFailureAlert, notifyModerators: ports.notifyModerators },
        {
            subject: "Sticky Manager could not update its backup page",
            bodyMarkdown: [
                `Sticky Manager could not update its backup page, ${BACKUP_PAGE}, since ${formatSavedAt(failedAt)}. It retries every hour.`,
                "The thread configs themselves are saved, and every change is still recorded in the change history.",
            ].join("\n\n"),
        },
        "that the backup page is behind",
    );
}

/**
 * The hourly check's part: writes the backup page if it is behind. A failure here, after the change's own write failed,
 * alerts moderators once; a successful write lets the next failure alert them again.
 */
export async function catchUpBackup(ports: CatchUpPorts, now: Date): Promise<BackupOutcome> {
    const outcome = await writeBackup(ports, now);
    if (outcome === "failed") {
        await alertBehind(ports, (await ports.backupState.read()).failedAt ?? now);
    } else if (outcome === "written" || outcome === "current") {
        await ports.backupFailureAlert.release();
    }

    return outcome;
}

/** The backup page's last 25 revisions, newest first, for Import's list of earlier backups. */
export async function listBackupRevisions(
    ports: Readonly<{ backupPage: Pick<ConfigurationPorts["backupPage"], "revisions"> }>,
): Promise<readonly BackupRevision[]> {
    return await ports.backupPage.revisions(LISTED_REVISIONS);
}
