import { addHours } from "date-fns";
import type { EndingReason } from "../../changes/index.js";
import type { Schedule, ThreadConfig } from "../../configuration/index.js";

// A daily live post runs until the first post time at least this many hours after it was created, so one created
// shortly before its post time (by a comment-cap rotation, say) is not rotated again almost at once.
const MIN_HOURS_BEFORE_DAILY_ROTATION = 6;
const DAYS_PER_WEEK = 7;

type Monthly = Extract<Schedule, Readonly<{ kind: "monthly" }>>;
function inMonth(year: number, month: number, schedule: Monthly): Date {
    const { rule, hours, minutes } = schedule;
    const date = (day: number): Date => new Date(Date.UTC(year, month, day, hours, minutes));
    const last = new Date(Date.UTC(year, month + 1, 0));
    if ("day" in rule) {
        return date(Math.min(last.getUTCDate(), rule.day));
    }
    if (rule.week === "last") {
        return date(last.getUTCDate() - ((last.getUTCDay() - rule.weekday + DAYS_PER_WEEK) % DAYS_PER_WEEK));
    }
    return date(1 + ((rule.weekday - date(1).getUTCDay() + DAYS_PER_WEEK) % DAYS_PER_WEEK) + rule.week * DAYS_PER_WEEK);
}
function nextMonthly(postDate: Date, schedule: Monthly): Date {
    const year = postDate.getUTCFullYear();
    const month = postDate.getUTCMonth();
    const candidate = inMonth(year, month, schedule);
    return candidate > postDate ? candidate : inMonth(year, month + 1, schedule);
}
/** When a live post created at `postDate` is due for rotation under `schedule`. */
export function getRotationTime(postDate: Date, schedule: Schedule): Date {
    if (schedule.kind === "monthly") {
        return nextMonthly(postDate, schedule);
    }
    const atPostTime = (dayOffset: number): Date =>
        new Date(
            Date.UTC(
                postDate.getUTCFullYear(),
                postDate.getUTCMonth(),
                postDate.getUTCDate() + dayOffset,
                schedule.hours,
                schedule.minutes,
            ),
        );

    if (schedule.kind === "daily") {
        // Counted from the next post time after creation, which may fall on the next UTC day.
        const nextDay = atPostTime(0).getTime() > postDate.getTime() ? 0 : 1;
        const tooSoon = atPostTime(nextDay).getTime() < addHours(postDate, MIN_HOURS_BEFORE_DAILY_ROTATION).getTime();
        return atPostTime(tooSoon ? nextDay + 1 : nextDay);
    }

    const daysUntil = (schedule.weekday - postDate.getUTCDay() + DAYS_PER_WEEK) % DAYS_PER_WEEK;
    // A weekly live post created on its own weekday runs until that weekday next week.
    return atPostTime(daysUntil === 0 ? DAYS_PER_WEEK : daysUntil);
}

export interface LivePostState {
    readonly createdAt: Date;
    readonly numberOfComments: number;
}

/**
 * What makes a thread config's live post due for rotation: its schedule, if it has one, and its comment cap, if it has
 * one.
 */
export interface RotationTriggers {
    readonly schedule: Schedule | undefined;
    readonly commentCap: number | undefined;
}

/** When a live post is next due by time, and whether it then ends rather than rotates. */
export interface DueTime {
    readonly at: Date;
    readonly ends: boolean;
}

/** Why a live post is due for rotation. */
export type RotationReason =
    Readonly<{ kind: "comment cap"; commentCap: number }> | Readonly<{ kind: "rotation time"; rotationTime: Date }>;

/**
 * Why a live post is due for rotation at `now`: its rotation time has passed, or else it has reached its comment cap.
 * Undefined while it is not due.
 */
export function findRotationReason(
    post: LivePostState,
    rotatesOn: RotationTriggers,
    now: number,
): RotationReason | undefined {
    const { schedule } = rotatesOn;
    const rotationTime = schedule === undefined ? undefined : getRotationTime(post.createdAt, schedule);
    if (rotationTime !== undefined && rotationTime.getTime() < now) {
        return { kind: "rotation time", rotationTime };
    }

    const { commentCap } = rotatesOn;
    return commentCap !== undefined && post.numberOfComments >= commentCap
        ? { kind: "comment cap", commentCap }
        : undefined;
}

/** When a one-off thread's live post, created at `postDate`, reaches its age limit of `hours`. */
export function getAgeLimitTime(postDate: Date, hours: number): Date {
    return addHours(postDate, hours);
}

/**
 * What makes a thread config's live post due, and what is done then: a recurring thread rotates; a sunset thread ends
 * at its rotation trigger instead; a one-off thread ends at its age limit or comment cap.
 */
export interface DueTriggers extends RotationTriggers {
    /** A one-off thread's age limit, in hours. */
    readonly ageLimit: number | undefined;
    readonly onDue: "end" | "rotate" | "sunset";
}

/** What a live post's due trigger makes the refresh do. */
export type DueAction =
    Readonly<{ kind: "end"; reason: EndingReason }> | Readonly<{ kind: "rotate"; reason: RotationReason }>;

/** When a one-off thread's live post ends: at its age limit, or else at its comment cap; undefined while neither. */
function findOneOffEnding(post: LivePostState, triggers: DueTriggers, now: number): DueAction | undefined {
    const { ageLimit, commentCap } = triggers;
    if (ageLimit !== undefined && getAgeLimitTime(post.createdAt, ageLimit).getTime() <= now) {
        return { kind: "end", reason: { kind: "ageLimit", hours: ageLimit } };
    }

    return commentCap !== undefined && post.numberOfComments >= commentCap
        ? { kind: "end", reason: { kind: "commentCap", commentCap, sunset: false } }
        : undefined;
}

/**
 * What a live post is due for at `now`: a one-off thread ends at its age limit or comment cap; a recurring thread
 * rotates at its rotation time or comment cap, or, with a sunset, ends there instead. Undefined while nothing is due.
 */
export function findDueAction(post: LivePostState, triggers: DueTriggers, now: number): DueAction | undefined {
    if (triggers.onDue === "end") {
        return findOneOffEnding(post, triggers, now);
    }

    const reason = findRotationReason(post, triggers, now);
    if (reason === undefined || triggers.onDue === "rotate") {
        return reason === undefined ? undefined : { kind: "rotate", reason };
    }

    return reason.kind === "comment cap"
        ? { kind: "end", reason: { kind: "commentCap", commentCap: reason.commentCap, sunset: true } }
        : { kind: "end", reason: { kind: "rotationTime" } };
}

/** When a live post created at `createdAt` is next due by time; undefined when only its comment cap makes it due. */
export function findDueTime(createdAt: Date, triggers: DueTriggers): DueTime | undefined {
    if (triggers.ageLimit !== undefined) {
        return { at: getAgeLimitTime(createdAt, triggers.ageLimit), ends: true };
    }

    return triggers.schedule === undefined
        ? undefined
        : { at: getRotationTime(createdAt, triggers.schedule), ends: triggers.onDue !== "rotate" };
}

/**
 * Whether a post is surely below its comment cap, going by the count a comment's event reports. The count may leave
 * out the new comment, so one comment of margin; 0 means the event did not say, since a post that has just been
 * commented on has at least one.
 */
export function isClearlyBelowCommentCap(reportedComments: number, commentCap: number): boolean {
    return reportedComments > 0 && reportedComments + 1 < commentCap;
}

/** Whether a thread config is running, and whether it is pinned, as a refresh order reads them. */
export type RefreshOrderRules = Readonly<{
    isRunning: (config: ThreadConfig) => boolean;
    isPinned: (config: ThreadConfig) => boolean;
}>;

/**
 * The thread configs a refresh visits, in order: those `isRunning` says run, those `isPinned` says are pinned first,
 * otherwise in config page order.
 */
export function refreshOrder(configs: readonly ThreadConfig[], rules: RefreshOrderRules): readonly ThreadConfig[] {
    // Array.prototype.sort is stable, so each group keeps its config page order.
    return configs
        .filter(rules.isRunning)
        .sort((first, second): number => Number(rules.isPinned(second)) - Number(rules.isPinned(first)));
}

export function earliest(dates: readonly (Date | undefined)[]): Date | undefined {
    return dates
        .filter((date): date is Date => date !== undefined)
        .sort((first, second): number => first.getTime() - second.getTime())[0];
}
