import { formatDistanceStrict } from "date-fns";
import { describeListProblem, lifecycleOf, MAX_RUNNING } from "./configuration/index.js";
import type {
    BackupStatus,
    ListProblem,
    ThreadConfig,
    ThreadConfigsStatus,
    ThreadLifecycle,
} from "./configuration/index.js";
import { needsAttention } from "./rotation/index.js";
import type {
    AttentionReason,
    CheckFinding,
    HourlyCheckStatus,
    ThreadStatus,
    ThreadStatuses,
} from "./rotation/index.js";

// The status's wording, in CONTEXT.md's terms: times, the summary, the hourly check and the thread configs; one thread's
// status is worded in threadStatusText.ts. Times are UTC, as postTime and the logs are, each with how long ago or how
// soon.

// An ISO time to the minute, "2026-04-21T10:00", is its first 16 characters.
const OVERDUE_AFTER_MS = 5_400_000;
const MINUTE_ISO_LENGTH = 16;
/**
 * The most one config problem or failure shows: either can run long, and the log or modmail has it whole. A list is
 * never cut: each of its lines is.
 */
export const MAX_FIELD_TEXT = 500;

export const UNREADABLE_SUMMARY = "Sticky Manager cannot read its stored thread configs.";

/** `at` to the minute in UTC: "2026-04-21 10:00 UTC". */
export function formatUtc(at: Date): string {
    return `${at.toISOString().slice(0, MINUTE_ISO_LENGTH).replace("T", " ")} UTC`;
}

/** `at` in UTC, with how long before or after `now` it is: "2026-04-21 12:30 UTC (in 3 hours)". */
export function formatTime(at: Date, now: Date): string {
    return `${formatUtc(at)} (${formatDistanceStrict(at, now, { addSuffix: true })})`;
}

/** `text`, cut to MAX_FIELD_TEXT characters, ending in an ellipsis, when longer. */
export function cut(text: string): string {
    return text.length > MAX_FIELD_TEXT ? `${text.slice(0, MAX_FIELD_TEXT - 1)}…` : text;
}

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

/** How many threads run, against the limit, and how many are paused and ended: "8 of 10 running, 3 paused, 2 ended." */
export function describeRunning(configs: readonly ThreadConfig[]): string {
    const countOf = (lifecycle: ThreadLifecycle): number =>
        configs.filter((config: ThreadConfig): boolean => lifecycleOf(config) === lifecycle).length;
    const running = countOf("running");
    const ended = countOf("ended");
    const paused = countOf("paused");
    if (running > MAX_RUNNING) {
        return `${String(running)} running; at most ${String(MAX_RUNNING)} can run. Pause or delete ${String(running - MAX_RUNNING)}.`;
    }

    const counts = [
        `${String(running)} of ${String(MAX_RUNNING)} running`,
        ...(paused === 0 ? [] : [`${String(paused)} paused`]),
        ...(ended === 0 ? [] : [`${String(ended)} ended`]),
    ];
    return `${counts.join(", ")}.`;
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
