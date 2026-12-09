import { formatDistanceStrict } from "date-fns";
import { describeListProblem, MAX_RUNNING } from "./configuration/index.js";
import type { BackupStatus, Pin, ThreadConfig, ThreadConfigsStatus } from "./configuration/index.js";
import { OLD_REDDIT_SLOTS } from "./highlights/index.js";
import { needsAttention } from "./rotation/index.js";
import type {
    AttentionReason,
    CheckFinding,
    Handover,
    HourlyCheckStatus,
    LastRefresh,
    LivePostStatus,
    OwnTextRecord,
    ReadableThreadStatus,
    ThreadStatus,
    ThreadStatuses,
} from "./rotation/index.js";

// The status's wording, in CONTEXT.md's terms. Times are UTC, as postTime and the logs are, each with how long ago or
// how soon.

// An ISO time to the minute, "2026-04-21T10:00", is its first 16 characters.
const MINUTE_ISO_LENGTH = 16;
/** The most one field shows: a config problem or a failure can run long, and the log or modmail has it whole. */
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

function isPaused(status: ThreadStatus): boolean {
    return status.kind === "readable" && !status.running;
}

/** The summary: how many managed threads run well, how many need attention, and how many are paused. */
export function describeSummary(statuses: ThreadStatuses): string {
    const total = statuses.threads.length;
    const needing = statuses.threads.filter(needsAttention).length;
    const paused = statuses.threads.filter(isPaused).length;
    const pausedCount = paused === 0 ? "" : `, ${String(paused)} paused`;
    return `${count(total, "managed thread", "managed threads")}: ${String(total - needing - paused)} running, ${needCount(needing)}${pausedCount}.`;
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
            ? `No hourly run missed since ${since}.`
            : `${count(runs.missed.length, "hourly run", "hourly runs")} missed since ${since}, the latest due about ${formatUtc(latestMissed)}.`;
    return [...notScheduled, `Last ran ${formatTime(runs.last, now)}.`, missed].join(" ");
}

/** How many threads run, against the limit, and how many are paused: "8 of 10 running, 3 paused." */
export function describeRunning(configs: readonly ThreadConfig[]): string {
    const running = configs.filter((config: ThreadConfig): boolean => config.enabled).length;
    const paused = configs.length - running;
    if (running > MAX_RUNNING) {
        return `${String(running)} running; at most ${String(MAX_RUNNING)} can run. Pause or delete ${String(running - MAX_RUNNING)}.`;
    }

    return paused === 0
        ? `${String(running)} of ${String(MAX_RUNNING)} running.`
        : `${String(running)} of ${String(MAX_RUNNING)} running, ${String(paused)} paused.`;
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
                  ...status.problems.map(describeListProblem),
              ];
    return [...lines, describeBackupPage(status.backup, now)].join("\n");
}

/**
 * Where a live post sits in the highlights, and where its thread config puts it when that differs: moderators may move
 * it by hand, and it returns at its next rotation.
 */
function describePin(slot: number | undefined, pin: Pin): string {
    const where =
        slot === undefined
            ? "not pinned"
            : `pinned in slot ${String(slot)}${slot <= OLD_REDDIT_SLOTS ? " (old.reddit sticky)" : ""}`;
    if (pin.kind === "slot" && slot !== pin.slot) {
        const returns = slot === undefined ? "it is pinned" : "it returns";
        return `${where}; set to slot ${String(pin.slot)}, ${returns} at its next rotation`;
    }

    return pin.kind === "keepSlot" && slot === undefined ? `${where}; it is pinned again at its next rotation` : where;
}

export function describeLivePost(livePost: LivePostStatus, pin: Pin, now: Date): string {
    switch (livePost.kind) {
        case "none":
            return "None: a refresh publishes one.";
        case "unreadable":
            return `Could not read ${livePost.postId} from Reddit.`;
        case "readable":
            return `${livePost.title} (${livePost.id}), ${describePin(livePost.slot, pin)}, posted ${formatTime(livePost.createdAt, now)}`;
    }
}

/** A thread's live post: for a paused thread, saying it stays as it is, as nothing refreshes or rotates it. */
export function describeThreadLivePost(status: ReadableThreadStatus, now: Date): string {
    if (status.running) {
        return describeLivePost(status.livePost, status.pin, now);
    }

    return status.livePost.kind === "none"
        ? "None: one is published when the thread resumes."
        : `${describeLivePost(status.livePost, { kind: "none" }, now)} (paused: it stays as it is until the thread resumes)`;
}

/** Who set a live post's own text, and when. */
export function describeOwnTextSet(record: OwnTextRecord, now: Date): string {
    return `Set by u/${record.moderator} ${formatTime(record.at, now)}; refreshes keep it until the post rotates.`;
}

/** Comments against the live post's comment cap, or the count alone when no cap is stored for it. */
export function describeComments(livePost: Exclude<LivePostStatus, Readonly<{ kind: "none" }>>): string {
    if (livePost.kind === "unreadable") {
        return "Unknown";
    }

    return livePost.commentCap === undefined
        ? String(livePost.comments)
        : `${String(livePost.comments)} of ${String(livePost.commentCap)}`;
}

export function describeNextRefresh(status: ReadableThreadStatus, now: Date): string {
    const { nextRefreshAt, nextRefreshReason } = status.refreshStatus;
    if (!status.running) {
        return "None: it is paused";
    }

    if (nextRefreshAt === undefined) {
        return status.hasDueTime ? "None scheduled" : "None: only its comment cap rotates it";
    }

    const time = formatTime(nextRefreshAt, now);
    return nextRefreshReason === undefined ? time : `${time}, ${nextRefreshReason}`;
}

export function describeLastRefresh(lastRefresh: LastRefresh | undefined, now: Date): string {
    if (lastRefresh === undefined) {
        return "None yet";
    }

    return lastRefresh.outcome === "failed"
        ? `Failed ${formatTime(lastRefresh.at, now)}: ${lastRefresh.failure}`
        : `Succeeded ${formatTime(lastRefresh.at, now)}`;
}

export function describeLastSuccess(lastSuccessAt: Date | undefined, now: Date): string {
    return lastSuccessAt === undefined ? "Never" : formatTime(lastSuccessAt, now);
}

export function describeHandover(handover: Handover): string {
    return `Unfinished: new post ${handover.newPostId} is published; the next refresh finishes the handover.`;
}

function describeFinding(finding: CheckFinding): string {
    switch (finding.kind) {
        case "stuck":
            return `Its refresh due at ${formatUtc(finding.stuckAt)} has not run; the refresh check replaces it within the hour.`;
        case "missing":
            return "No refresh of it is pending; the refresh check requests one within the hour.";
        case "unapplied":
            return "Its saved thread config has not been applied; the refresh check requests a refresh within the hour.";
        case "no live post":
            return "It has no live post; the refresh check requests a refresh within the hour.";
        case "unfinished handover":
            return "Its handover is unfinished and no retry is pending; the refresh check requests a refresh within the hour.";
        case "unfinished ending":
            return "Its ending is unfinished and no retry is pending; the refresh check requests a refresh within the hour.";
    }
}

/** One reason a thread config needs attention, saying what happens next. */
export function describeAttention(reason: AttentionReason): string {
    switch (reason.kind) {
        case "failed":
            return "Its last refresh failed; it is retried within 15 minutes.";
        case "check":
            return describeFinding(reason.finding);
        case "postUnreadable":
            return "Its live post could not be read from Reddit.";
    }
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
