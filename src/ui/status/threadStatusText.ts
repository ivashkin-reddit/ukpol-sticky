import type { Pin } from "../../configuration/views.js";
import { OLD_REDDIT_SLOTS } from "../../highlights/views.js";
import type {
    AttentionReason,
    CheckFinding,
    Handover,
    LastRefresh,
    LivePostStatus,
    OwnTextRecord,
    ReadableThreadStatus,
} from "../../rotation/views.js";
import { cut, formatTime, formatUtc } from "../shared/displayText.js";

// One managed thread's status, in CONTEXT.md's terms: its live post, comments, refreshes, handover, and why it needs
// attention.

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

/**
 * A recorded ending retires only the post it names, even after a pause or a restart.
 */
export function describeThreadLivePost(status: ReadableThreadStatus, now: Date): string {
    const { livePost, endingPostId } = status;
    if (livePost.kind !== "none" && endingPostId === (livePost.kind === "readable" ? livePost.id : livePost.postId)) {
        return `${describeLivePost(livePost, { kind: "none" }, now)} (${status.lifecycle}: the next refresh finishes its ending)`;
    }

    switch (status.lifecycle) {
        case "running":
            return describeLivePost(status.livePost, status.pin, now);
        case "paused":
            if (
                status.handover !== undefined ||
                status.attention.some(
                    (reason: AttentionReason): boolean =>
                        reason.kind === "resumeWrite" || reason.kind === "reviewWrite",
                )
            ) {
                const current =
                    livePost.kind === "none"
                        ? "No live post recorded"
                        : describeLivePost(livePost, { kind: "none" }, now);
                return `${current} (paused with unfinished work)`;
            }
            return status.livePost.kind === "none"
                ? "None: one is published when the thread resumes."
                : `${describeLivePost(status.livePost, { kind: "none" }, now)} (paused: it stays as it is until the thread resumes)`;
        case "ended":
            return status.livePost.kind === "none"
                ? "None: it has ended."
                : `${describeLivePost(status.livePost, { kind: "none" }, now)} (ended: the next refresh finishes its ending)`;
    }
}

/** Who set a live post's own text, and when. */
export function describeOwnTextSet(record: OwnTextRecord, now: Date): string {
    if (record.moderator === "") {
        return `Custom text set ${formatTime(record.at, now)}. Kept until rotation.`;
    }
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

/** Why a thread has no next refresh: it has ended, nothing is scheduled, or only its comment cap makes it due. */
function describeNoNextRefresh(status: ReadableThreadStatus): string {
    if (status.endingPostId !== undefined || (status.lifecycle === "ended" && status.livePost.kind !== "none")) {
        return "None scheduled";
    }

    if (status.lifecycle === "ended") {
        return "None: it has ended";
    }

    if (status.hasDueTime) {
        return "None scheduled";
    }

    return `None: only its comment cap ${status.oneOff ? "ends" : "rotates"} it`;
}

export function describeLastRefresh(lastRefresh: LastRefresh | undefined, now: Date): string {
    if (lastRefresh === undefined) {
        return "None yet";
    }

    return lastRefresh.outcome === "failed"
        ? `Failed ${formatTime(lastRefresh.at, now)}: ${cut(lastRefresh.failure)}`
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
        case "resumeWrite":
            return reason.retryAt === undefined
                ? "A post or note was recorded. The hourly check requests a refresh to finish it."
                : `A post or note was recorded. Recovery scheduled for ${formatUtc(reason.retryAt)}.`;
        case "resumeHandover":
            return reason.retryAt === undefined
                ? "The hourly check requests a refresh to finish the handover."
                : `Handover recovery scheduled for ${formatUtc(reason.retryAt)}.`;
        case "missingHold":
            return `The recheck due at ${formatUtc(reason.until)} is missing. The hourly check restores it.`;
        case "expiredHold":
            return "The publication hold has expired. The hourly check requests a fresh check.";
        case "reviewWrite":
            return "Check Reddit before retrying. Open Sticky Manager threads to review the result.";
        case "failed":
            return "Its last refresh failed. Check Next refresh for the retry.";
        case "check":
            return describeFinding(reason.finding);
        case "postUnreadable":
            return "Its live post could not be read from Reddit.";
    }
}
function describeScheduled(status: ReadableThreadStatus, now: Date): string {
    const { nextRefreshAt, nextRefreshReason } = status.refreshStatus;
    if (status.lifecycle === "paused" && status.endingPostId === undefined && status.handover === undefined) {
        return "None: it is paused";
    }

    if (nextRefreshAt === undefined) {
        return describeNoNextRefresh(status);
    }

    const time = formatTime(nextRefreshAt, now);
    return nextRefreshReason === undefined ? time : `${time}, ${nextRefreshReason}`;
}

export function describeNextRefresh(status: ReadableThreadStatus, now: Date): string {
    const recovery = status.attention.find(
        (reason: AttentionReason): boolean =>
            reason.kind !== "check" && reason.kind !== "failed" && reason.kind !== "postUnreadable",
    );
    if (recovery !== undefined) {
        return describeAttention(recovery);
    }
    if (status.heldUntil !== undefined) {
        return `${formatTime(status.heldUntil, now)}, to recheck after three automatic posts in 15 minutes`;
    }
    return describeScheduled(status, now);
}
