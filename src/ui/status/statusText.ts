import { describeListProblem } from "../../configuration/views.js";
import type { BackupStatus, ListProblem, ThreadConfigsStatus } from "../../configuration/views.js";
import { needsAttention } from "../../rotation/views.js";
import type {
    AttentionReason,
    CheckFinding,
    HourlyCheckStatus,
    ThreadStatus,
    ThreadStatuses,
} from "../../rotation/views.js";
import { formatUtc, formatTime, cut } from "../shared/displayText.js";
import { describeRunning } from "../shared/runningCounts.js";

// The status's wording, in CONTEXT.md's terms: times, the summary, the hourly check and the thread configs; one thread's
// status is worded in threadStatusText.ts. Times are UTC, as postTime and the logs are, each with how long ago or how
// soon.

const OVERDUE_AFTER_MS = 5_400_000;
export const UNREADABLE_SUMMARY = "Sticky Manager cannot read its stored thread configs.";

function count(amount: number, one: string, many: string): string {
    return `${String(amount)} ${amount === 1 ? one : many}`;
}

function needCount(amount: number): string {
    return `${String(amount)} ${amount === 1 ? "needs" : "need"} attention`;
}

/** Whether the status is of a thread in `lifecycle` that needs no attention. */
function isAtRest(status: ThreadStatus, lifecycle: "ended" | "paused"): boolean {
    return status.kind === "readable" && status.lifecycle === lifecycle && !needsAttention(status);
}

/**
 * The summary: how many managed threads run well, how many need attention, and how many are paused and ended. An ended
 * thread whose ending is unfinished counts among those needing attention.
 */
export function describeSummary(statuses: ThreadStatuses): string {
    const total = statuses.threads.length;
    const needing = statuses.threads.filter(needsAttention).length;
    const paused = statuses.threads.filter((status: ThreadStatus): boolean => isAtRest(status, "paused")).length;
    const ended = statuses.threads.filter((status: ThreadStatus): boolean => isAtRest(status, "ended")).length;
    const rest = [
        ...(paused === 0 ? [] : [`${String(paused)} paused`]),
        ...(ended === 0 ? [] : [`${String(ended)} ended`]),
    ];
    const running = total - needing - paused - ended;
    return `${count(total, "managed thread", "managed threads")}: ${[`${String(running)} running`, needCount(needing), ...rest].join(", ")}.`;
}

/**
 * The hourly refresh check: whether it is scheduled, when it last ran, and the hourly runs it missed since its record
 * of runs began, read from stored state, since the log stream can drop its lines.
 */
export function describeHourlyCheck(check: HourlyCheckStatus, now: Date): string {
    const notScheduled = check.scheduled ? [] : ["Not scheduled; the next refresh starts it again."];
    const { runs } = check;
    if (runs === undefined) {
        return [...notScheduled, "No run recorded yet."].join(" ");
    }

    const since = formatUtc(runs.first);
    const latestMissed = runs.missed.at(-1);
    const missed =
        latestMissed === undefined
            ? `No missed starts between ${since} and ${formatUtc(runs.last)}.`
            : `${count(runs.missed.length, "hourly run", "hourly runs")} missed since ${since}, the latest due about ${formatUtc(latestMissed)}.`;
    const completed =
        check.lastCompleted === undefined
            ? "No completed check recorded yet."
            : `Last completed ${formatTime(check.lastCompleted, now)}.`;
    const overdue = now.getTime() - (check.lastCompleted ?? runs.last).getTime() > OVERDUE_AFTER_MS;
    return [
        ...notScheduled,
        `Last started ${formatTime(runs.last, now)}.`,
        completed,
        ...(overdue ? ["Hourly check overdue. Check the schedule and live posts."] : []),
        missed,
    ].join(" ");
}

function describeBackupPage(backup: BackupStatus, now: Date): string {
    switch (backup.kind) {
        case "current":
            return backup.savedAt === undefined
                ? "Backup page: up to date."
                : `Backup page: up to date, saved ${formatTime(backup.savedAt, now)}.`;
        case "behind":
            return backup.failedAt === undefined
                ? "Backup page: behind the latest change; the hourly check writes it."
                : `Backup page: the last write failed at ${formatTime(backup.failedAt, now)}; the hourly check retries it.`;
        case "saved":
            return backup.savedAt === undefined
                ? "Backup page: never written."
                : `Backup page: last saved ${formatTime(backup.savedAt, now)}.`;
    }
}

/**
 * The thread configs: how many run and are paused, any problems the list holds, and the backup page. Stored thread
 * configs that cannot be read come first: then nothing refreshes.
 */
export function describeThreadConfigs(status: ThreadConfigsStatus, now: Date): string {
    const { list } = status;
    const lines =
        list.kind === "unreadable"
            ? [
                  "The stored thread configs cannot be read, so refreshes have stopped. Open Sticky Manager threads and restore the latest backup with Import.",
              ]
            : [
                  describeRunning(list.kind === "readable" ? list.configs : []),
                  ...status.problems.map((problem: ListProblem): string => cut(describeListProblem(problem))),
              ];
    return [...lines, describeBackupPage(status.backup, now)].join("\n");
}

function briefFinding(finding: CheckFinding): string {
    switch (finding.kind) {
        case "stuck":
            return "its refresh has not run";
        case "missing":
            return "no refresh of it is pending";
        case "unapplied":
            return "its saved thread config is not applied";
        case "no live post":
            return "it has no live post";
        case "unfinished handover":
            return "its handover is unfinished";
        case "unfinished ending":
            return "its ending is unfinished";
    }
}

function briefReason(reason: AttentionReason): string {
    switch (reason.kind) {
        case "resumeWrite":
            return "recorded post or note awaiting completion";
        case "resumeHandover":
            return "unfinished handover awaiting a refresh";
        case "missingHold":
            return "missing publication recheck";
        case "expiredHold":
            return "overdue publication recheck";
        case "reviewWrite":
            return "Check Reddit before retrying. Open Sticky Manager threads to review the result.";
        case "failed":
            return "its last refresh failed";
        case "check":
            return briefFinding(reason.finding);
        case "postUnreadable":
            return "its live post could not be read";
    }
}

function briefReasons(status: ThreadStatus): string {
    return status.kind === "unreadable"
        ? `${status.configName}: its status could not be read`
        : `${status.configName}: ${status.attention.map(briefReason).join(", ")}`;
}

/** The log line for a status shown: who saw it, the counts, and why each thread config needing attention does. */
export function describeShownStatus(username: string, threads: ThreadStatuses | undefined): string {
    if (threads === undefined) {
        return `Showed the status to u/${username}: the stored thread configs cannot be read.`;
    }

    const needing = threads.threads.filter(needsAttention);
    const counts = `${count(threads.threads.length, "thread config", "thread configs")}, ${needCount(needing.length)}`;
    const reasons = needing.map(briefReasons).join("; ");
    return `Showed the status to u/${username}: ${counts}${reasons === "" ? "" : ` (${reasons})`}.`;
}
