import { addHours, addMinutes, addSeconds, subMinutes } from "date-fns";
import { millisecondsInHour } from "date-fns/constants";
import { publicationDeadline } from "./publicationRules.js";
import type { PublicationWindow } from "./publicationRules.js";
import { uncertain } from "./recoveryRules.js";
import type { PendingWrite } from "./recoveryRules.js";
import type { DueTime } from "./rotationRules.js";

// A refresh scheduled for a time runs a few seconds after it, so whatever is due is due by then.
const REFRESH_JOB_DELAY_SECONDS = 5;
// How soon a thread config whose refresh failed is retried.
const RETRY_DELAY_MINUTES = 15;
// A pending refresh this long past its time is taken as stuck: Devvit runs a job within about a minute of its time.
const STUCK_AFTER_MINUTES = 10;

/** Why a thread config's next refresh is scheduled, as its log line ends. */
export type RefreshReason =
    | "to recheck after three automatic posts in 15 minutes"
    | "to apply its stored thread config"
    | "to end it"
    | "to finish its ending"
    | "to finish its handover"
    | "to publish its live post"
    | "to retry it after a failure"
    | "to rotate it";

/** Why a thread config's next refresh is due: a reason the rules gave, or a request for one now. */
export type NextRefreshReason = RefreshReason | "requested";

/** What the next-refresh rule reads of a thread config. */
export interface ThreadRefreshState {
    /** Whether its stored version is the one its last refresh applied. */
    readonly applied: boolean;
    /** Whether its refresh has just failed. */
    readonly failed: boolean;
    readonly hasLivePost: boolean;
    readonly hasUnfinishedHandover: boolean;
    /**
     * When its live post is next due by time, and whether it then ends; undefined when it has no live post, or only its
     * comment cap makes it due.
     */
    readonly dueTime: DueTime | undefined;
}

/** When a thread config's next refresh runs, and why. */
export interface NextRefresh {
    readonly at: Date;
    readonly reason: RefreshReason;
}

/** When a refresh due at `dueAt` runs as of `now`: a few seconds after it, and never in the past. */
function runTime(dueAt: Date, now: Date): Date {
    return addSeconds(new Date(Math.max(dueAt.getTime(), now.getTime())), REFRESH_JOB_DELAY_SECONDS);
}

/**
 * When a thread config's next refresh is due, and why; undefined when it needs none. The first case that applies
 * decides. A stored version not yet applied comes first, even after a failure, or the failed refresh's retry would
 * replace the refresh a save requested; it cannot repeat, since the retry records the version it used as applied. A
 * failure then waits the retry delay, leaving the rotation time out, so a thread config that keeps failing while
 * overdue is not refreshed every few seconds.
 */
export function findNextRefresh(state: ThreadRefreshState, now: Date): NextRefresh | undefined {
    if (!state.applied) {
        return { at: runTime(now, now), reason: "to apply its stored thread config" };
    }

    if (state.failed) {
        return { at: runTime(addMinutes(now, RETRY_DELAY_MINUTES), now), reason: "to retry it after a failure" };
    }

    if (!state.hasLivePost) {
        return { at: runTime(now, now), reason: "to publish its live post" };
    }

    if (state.hasUnfinishedHandover) {
        return { at: runTime(now, now), reason: "to finish its handover" };
    }

    return state.dueTime === undefined
        ? undefined
        : { at: runTime(state.dueTime.at, now), reason: state.dueTime.ends ? "to end it" : "to rotate it" };
}

/** Only recorded work can continue after a pause. A handover finishes before any ending. */
export function findInactiveRefresh(
    state: Readonly<{ failed: boolean; work: "handover" | "ending" | undefined }>,
    now: Date,
): NextRefresh | undefined {
    if (state.work === undefined) {
        return undefined;
    }

    return state.failed
        ? { at: runTime(addMinutes(now, RETRY_DELAY_MINUTES), now), reason: "to retry it after a failure" }
        : {
              at: runTime(now, now),
              reason: state.work === "handover" ? "to finish its handover" : "to finish its ending",
          };
}

/** Whether a refresh due at `runAt` can still be expected to run as of `now`: it is not long past its time. */
export function isOnTime(runAt: Date, now: Date): boolean {
    return runAt.getTime() > subMinutes(now, STUCK_AFTER_MINUTES).getTime();
}

/** Whether a refresh due at `runAt` runs at once as of `now`: on time, and no later than one requested now. */
export function isDueAtOnce(runAt: Date, now: Date): boolean {
    return isOnTime(runAt, now) && runAt.getTime() <= runTime(now, now).getTime();
}

/** Whether a refresh due at `runAt` runs within the retry delay as of `now`, as a retry scheduled now would. */
export function isDueWithinRetryDelay(runAt: Date, now: Date): boolean {
    return isOnTime(runAt, now) && runAt.getTime() <= runTime(addMinutes(now, RETRY_DELAY_MINUTES), now).getTime();
}

/**
 * Whether a refresh due at `runAt` is a retry still to come as of `now`: due later than now, and within the retry
 * delay. One whose time has come does not count: the scheduler lists a job until it has run, so after a failure it may
 * be the failed refresh's own job.
 */
export function isRetryToCome(runAt: Date, now: Date): boolean {
    return runAt.getTime() > now.getTime() && isDueWithinRetryDelay(runAt, now);
}

/** What the refresh check reads of a thread config in force. */
export interface ThreadCheckState {
    readonly applied: boolean;
    readonly hasLivePost: boolean;
    readonly hasUnfinishedHandover: boolean;
    /** Whether an ending of it is recorded and not finished. */
    readonly hasUnfinishedEnding: boolean;
    /** Whether its live post is due by time: a schedule, or a one-off thread's age limit. */
    readonly hasDueTime: boolean;
    /** When each of its pending refreshes is due. */
    readonly pendingRunTimes: readonly Date[];
}

/** What the refresh check reads of an ended thread config. */
export type EndedCheckState = Pick<ThreadCheckState, "hasLivePost" | "hasUnfinishedEnding" | "pendingRunTimes">;

/** Why the refresh check requests a thread config's refresh. */
export type CheckFinding =
    | Readonly<{ kind: "missing" }>
    | Readonly<{ kind: "no live post" }>
    | Readonly<{ kind: "stuck"; stuckAt: Date }>
    | Readonly<{ kind: "unapplied" }>
    | Readonly<{ kind: "unfinished ending" }>
    | Readonly<{ kind: "unfinished handover" }>;

/** What makes a thread config need a refresh now, if anything does. */
function findNeedNow(state: ThreadCheckState): CheckFinding | undefined {
    // An ending recorded before the thread was started again is finished by its next refresh.
    if (state.hasUnfinishedEnding) {
        return { kind: "unfinished ending" };
    }

    if (!state.applied) {
        return { kind: "unapplied" };
    }

    if (!state.hasLivePost) {
        return { kind: "no live post" };
    }

    return state.hasUnfinishedHandover ? { kind: "unfinished handover" } : undefined;
}

/**
 * Whether the refresh check must request a thread config's refresh, and why; undefined when it need not. A pending
 * refresh long past its time is stuck and is replaced. A thread config that needs a refresh now gets one unless a
 * refresh of it is due within the retry delay, so a pending retry is left alone; one with a schedule gets one when no
 * refresh of it is pending.
 */
export function findCheckFinding(state: ThreadCheckState, now: Date): CheckFinding | undefined {
    const stuckAt = state.pendingRunTimes.find((runAt: Date): boolean => !isOnTime(runAt, now));
    if (stuckAt !== undefined) {
        return { kind: "stuck", stuckAt };
    }

    const needNow = findNeedNow(state);
    if (needNow !== undefined) {
        const retryPending = state.pendingRunTimes.some((runAt: Date): boolean => isDueWithinRetryDelay(runAt, now));
        return retryPending ? undefined : needNow;
    }

    return state.hasDueTime && state.pendingRunTimes.length === 0 ? { kind: "missing" } : undefined;
}

/**
 * Whether the refresh check must request an ended thread config's refresh: when it still has a live post, or an
 * unfinished ending, and no refresh of it is due within the retry delay.
 */
export function findEndedCheckFinding(state: EndedCheckState, now: Date): CheckFinding | undefined {
    if (!state.hasLivePost && !state.hasUnfinishedEnding) {
        return undefined;
    }

    const retryPending = state.pendingRunTimes.some((runAt: Date): boolean => isDueWithinRetryDelay(runAt, now));
    return retryPending ? undefined : { kind: "unfinished ending" };
}

/** A thread config as the refresh check reads it, by its lifecycle: all of it while running, less otherwise. */
export type CheckSubject =
    | Readonly<{ lifecycle: "running"; state: ThreadCheckState }>
    | Readonly<{ lifecycle: "paused" | "ended"; state: EndedCheckState }>;

/**
 * Whether the refresh check must request a thread config's refresh, and why, by its lifecycle. A running one needs what
 * its schedule, changes and recoveries call for; an ended one, its ending finished; a paused one, only an ending
 * recorded before it was paused, as its live post otherwise stays as it is. The check and the status both decide by
 * this, so they cannot disagree.
 */
export function findSubjectCheckFinding(subject: CheckSubject, now: Date): CheckFinding | undefined {
    switch (subject.lifecycle) {
        case "running":
            return findCheckFinding(subject.state, now);
        case "ended":
            return findEndedCheckFinding(subject.state, now);
        case "paused":
            return findEndedCheckFinding({ ...subject.state, hasLivePost: false }, now);
    }
}

/** A pending write takes priority over an ordinary schedule, even after a pause. */
export type RecoveryReason =
    | Readonly<{ kind: "reviewWrite" | "expiredHold" }>
    | Readonly<{ kind: "resumeWrite" | "resumeHandover"; retryAt?: Date }>
    | Readonly<{ kind: "missingHold"; until: Date }>;
export type Recovery = RecoveryReason | Readonly<{ kind: "ordinary" }> | Readonly<{ kind: "held"; until: Date }>;

export function recoveryBeforeWindow(
    write: PendingWrite | undefined,
    enabled: boolean,
    facts: Readonly<{ handover: boolean; pending: readonly Date[]; now: Date }>,
): Recovery | undefined {
    if (uncertain(write)) {
        return { kind: "reviewWrite" };
    }
    if (write !== undefined || (!enabled && facts.handover)) {
        const retryAt = facts.pending.find((at: Date): boolean => isDueWithinRetryDelay(at, facts.now));
        return {
            kind: write === undefined ? "resumeHandover" : "resumeWrite",
            ...(retryAt === undefined ? {} : { retryAt }),
        };
    }
    return enabled && !facts.handover ? undefined : { kind: "ordinary" };
}

export function hasRecheck(pending: readonly Date[], until: Date): boolean {
    return pending.some((at: Date): boolean => at.getTime() === until.getTime());
}

export function checkWindow(window: PublicationWindow, pending: readonly Date[], now: Date): Recovery {
    if (!window.held) {
        return { kind: "ordinary" };
    }
    const until = publicationDeadline(window, now.getTime());
    if (until === undefined) {
        return { kind: "expiredHold" };
    }
    return hasRecheck(pending, until) ? { kind: "held", until } : { kind: "missingHold", until };
}

/** How long the refresh check keeps its record of its runs: a 7-day soak, and a day besides. */
export const CHECK_RUNS_KEPT_DAYS = 8;

/**
 * The hourly runs the refresh check missed between its recorded runs, oldest first. Only its hourly cron runs it, so
 * its runs come about an hour apart: each whole hour more between two runs is a run missed, due that many hours after
 * the first of them. A run a little late, or delivered twice, misses none.
 */
export function findMissedChecks(runs: readonly Date[]): readonly Date[] {
    return runs.flatMap((run: Date, index: number): Date[] => {
        const previous = runs[index - 1];
        if (previous === undefined) {
            return [];
        }

        const missed = Math.round((run.getTime() - previous.getTime()) / millisecondsInHour) - 1;
        return Array.from({ length: Math.max(0, missed) }, (_unused: unknown, hour: number): Date =>
            addHours(previous, hour + 1),
        );
    });
}
