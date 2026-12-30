import { readThreadConfigsText } from "../../codecs/threadConfigsText.js";
import { CONFIG_PAGE } from "../../domain/threadConfig.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { ConfigPageRevision, ConfigurationPorts, RetiredMarker } from "../../ports.js";
import { writeBackup } from "../backups/backup.js";
import type { BackupPorts } from "../backups/backup.js";
import { describeListProblem, summarizeProblem } from "../configProblemWording.js";
import { changeThreadConfigs } from "../editing/changeThreadConfigs.js";
import type { ChangePathPorts } from "../editing/changeThreadConfigs.js";
import { listProblems } from "../evaluate.js";
import { checkRunningCount } from "../health/runningCount.js";
import { alertListProblems } from "./listProblemsAlert.js";

// The 2.0.0 upgrade moves the thread configs off the config page: the last revision nothing applied is applied, the
// page is marked retired (once, with its change history entry), the first backup is written, and the page's content
// becomes a notice. Each step checks what is done, so the hourly check finishes an interrupted retirement.

export const CONFIG_PAGE_NOTICE_START = "Sticky Manager stopped reading this page";
const NOTICE_REASON = "Sticky Manager 2.0.0 moved the thread configs to its mod menu; see stickymgr/backup";
// "2026-11-20T03:00:00.000Z": the date is its first 10 characters.
const DATE_LENGTH = 10;

export type RetirementPorts = BackupPorts & ChangePathPorts & Pick<ConfigurationPorts, "page" | "retirement" | "store">;

/** The notice the config page holds once retired; the date is in UTC, as every time the app shows. */
export function configPageNotice(now: Date): string {
    return `${CONFIG_PAGE_NOTICE_START} on ${now.toISOString().slice(0, DATE_LENGTH)} (version 2.0.0). Manage threads from the subreddit's mod menu: Sticky Manager threads, with Sticky Manager help beside it. The thread configs as they stood are on stickymgr/backup and in this page's history.`;
}

function isNotice(content: string): boolean {
    return content.trimStart().startsWith(CONFIG_PAGE_NOTICE_START);
}

function addresseeOf(revision: ConfigPageRevision): string {
    return revision.authorName === undefined ? "Moderators" : `/u/${revision.authorName}`;
}

/** The page's current revision; undefined when the page does not exist. A failed read throws, so the step retries. */
async function readPage(ports: RetirementPorts): Promise<ConfigPageRevision | undefined> {
    if (!(await ports.page.exists())) {
        return undefined;
    }

    const revision = await ports.page.read();
    if (revision === undefined) {
        throw new Error(
            `Could not read the config page ${CONFIG_PAGE}; the retirement retries at the next hourly check.`,
        );
    }

    return revision;
}

/** Tells the revision's author it was not applied, and records it as rejected so a repeated step does not again. */
async function rejectRevision(revision: ConfigPageRevision, problem: string, ports: RetirementPorts): Promise<void> {
    console.warn(`Did not apply config page revision ${revision.revisionId} at the move: ${problem}.`);
    await ports.notifyModerators({
        subject: `Your last edit to ${CONFIG_PAGE} was not applied`,
        bodyMarkdown: `${addresseeOf(revision)}, Sticky Manager now manages threads from the subreddit's mod menu, and your last edit to ${CONFIG_PAGE} (revision ${revision.revisionId}) was not applied: ${problem}. Make the change in Sticky Manager threads.`,
    });
    await ports.store.writeRejectedRevision(revision.revisionId);
}

/** Stores the revision's thread configs through the change path, as the config page's last revision. */
async function applyRevision(
    revision: ConfigPageRevision,
    configs: readonly ThreadConfig[],
    ports: RetirementPorts,
): Promise<void> {
    const outcome = await changeThreadConfigs(
        {
            change: { kind: "replace", configs, source: "configPage", revisionId: revision.revisionId },
            expected: { kind: "none" },
            moderator: revision.authorName,
            dropOwnText: false,
        },
        ports,
    );
    if (outcome.kind === "refused") {
        await rejectRevision(revision, outcome.problems.map(describeListProblem).join(" "), ports);
        return;
    }

    if (outcome.kind === "stale") {
        await rejectRevision(revision, "Sticky Manager kept the newer settings saved during the upgrade", ports);
        return;
    }

    // Only a busy store is left: other changes kept landing first, so the migration tries again later.
    if (outcome.kind === "busy") {
        throw new Error(
            `Could not store config page revision ${revision.revisionId}: other changes kept landing first.`,
        );
    }

    await ports.store.writeAcceptedRevision(revision.revisionId);
}

/** Step 1: applies the page's revision if nothing applied or rejected it; returns the revision considered. */
async function applyLastRevision(ports: RetirementPorts): Promise<string | undefined> {
    const revision = await readPage(ports);
    if (revision === undefined || isNotice(revision.content)) {
        return revision?.revisionId;
    }

    const [accepted, rejected] = await Promise.all([
        ports.store.readAcceptedRevision(),
        ports.store.readRejectedRevision(),
    ]);
    if (revision.revisionId !== accepted && revision.revisionId !== rejected) {
        const read = readThreadConfigsText(revision.content);
        await (read.kind === "invalid"
            ? rejectRevision(revision, summarizeProblem(read.problem), ports)
            : applyRevision(revision, read.configs, ports));
    }

    return revision.revisionId;
}

/** Steps 1 and 2: the last revision applied, then the page marked retired with its change history entry, once. */
async function markRetired(ports: RetirementPorts, now: Date): Promise<RetiredMarker> {
    const revisionId = await applyLastRevision(ports);
    const created: RetiredMarker = { at: now, revisionId, noticeWritten: false, problemsAlerted: false };
    const marked = await ports.retirement.markRetired(created, { kind: "move", at: now, revisionId });
    return marked === "marked" ? created : ((await ports.retirement.read()) ?? created);
}

/** Tells the author of an edit made after the move, which the move did not take, that it was not applied. */
async function reportLateEdit(revision: ConfigPageRevision, ports: RetirementPorts): Promise<void> {
    await ports.notifyModerators({
        subject: `An edit to ${CONFIG_PAGE} was not applied`,
        bodyMarkdown: `${addresseeOf(revision)}, your edit to ${CONFIG_PAGE} (revision ${revision.revisionId}) came after Sticky Manager moved its thread configs to the subreddit's mod menu, so it was not applied; it is in the page's history. Make the change in Sticky Manager threads.`,
    });
}

/** Step 4: the notice replaces the page's content; an edit made after the migrated revision is reported to its author. */
async function writeNotice(marker: RetiredMarker, ports: RetirementPorts, now: Date): Promise<RetiredMarker> {
    const revision = await readPage(ports);
    if (revision !== undefined && !isNotice(revision.content)) {
        if (marker.revisionId !== undefined && revision.revisionId !== marker.revisionId) {
            await reportLateEdit(revision, ports);
        }

        await ports.page.writeNotice(configPageNotice(now), NOTICE_REASON);
        console.log(`Wrote the notice on the config page ${CONFIG_PAGE}.`);
    }

    const updated = { ...marker, noticeWritten: true };
    await ports.retirement.update(updated);
    return updated;
}

/** Step 5: the stored list's problems under rules it was not checked against, alerted once. */
async function alertProblems(marker: RetiredMarker, ports: RetirementPorts): Promise<void> {
    const { list } = await ports.threadConfigStore.read();
    if (list.kind === "readable") {
        await alertListProblems(listProblems(list.configs), ports);
        await checkRunningCount(ports);
    }

    await ports.retirement.update({ ...marker, problemsAlerted: true });
}

/** Step 3: the backup page holds the stored list before the notice points moderators to it. */
async function backUp(ports: RetirementPorts, now: Date): Promise<void> {
    const outcome = await writeBackup(ports, now);
    if (outcome !== "current" && outcome !== "written") {
        throw new Error(
            `The backup page could not be written (${outcome}), so the config page keeps its content until it is.`,
        );
    }
}

/** The config page's retirement, run once by the migration runner; safe to repeat after an interruption. */
export async function retireConfigPage(ports: RetirementPorts, now: Date): Promise<void> {
    const marker = (await ports.retirement.read()) ?? (await markRetired(ports, now));
    await backUp(ports, now);
    const noticed = marker.noticeWritten ? marker : await writeNotice(marker, ports, now);
    if (!noticed.problemsAlerted) {
        await alertProblems(noticed, ports);
    }
}
