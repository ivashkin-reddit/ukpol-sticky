import { getPin, lifecycleOf } from "../configuration/index.js";
import type { ThreadConfig } from "../configuration/index.js";
import { isClearlyBelowCommentCap } from "./domain/rotationRules.js";
import type { Ending, Handover, LivePosts, RotationPorts } from "./ports.js";
import { forgetThreadConfigs } from "./publication/forgetThreadConfigs.js";
import { withThreadLock } from "./publication/lockedRefresh.js";
import type { ThreadRefresher } from "./publication/lockedRefresh.js";
import { CancelledPublication } from "./publication/redditWrite.js";
import { refreshUnlocked } from "./publication/threadRefresh.js";
import type { ThreadOutcome } from "./publication/threadRefresh.js";
import { alertingOnThreadFailure, describeFailure } from "./scheduling/refreshFailures.js";
import {
    findRunningThreadConfig,
    findThreadConfig,
    keepRefreshCheckRunning,
    scheduleNextRefresh,
    scheduleRetry,
    stopRefreshing,
} from "./scheduling/refreshSchedule.js";

function findConfigNameOfLivePost(livePostIds: Readonly<Record<string, string>>, postId: string): string | undefined {
    return Object.entries(livePostIds).find(
        ([, livePostId]: readonly [string, string]): boolean => livePostId === postId,
    )?.[0];
}

/** Runs `step`, logging its failure as `what` rather than throwing it, so an earlier failure stays the one reported. */
async function tryStep(what: string, step: () => Promise<void>): Promise<void> {
    try {
        await step();
    } catch (error: unknown) {
        console.error(`${what}:`, error);
    }
}

/**
 * After the thread config's refresh failed: records it as applied anyway, so it is retried after the retry delay
 * rather than at once as if it had changed, schedules the retry and records the failure. A failure here is logged
 * rather than thrown, so the refresh's own failure is the one reported; the hourly refresh check recovers.
 */
async function recordFailedRefresh(
    config: ThreadConfig,
    failure: Readonly<{ at: Date; error: unknown }>,
    ports: RotationPorts,
): Promise<void> {
    await tryStep(
        `Could not schedule a retry of thread config ${config.name}; the hourly refresh check requests a refresh if none is pending`,
        async (): Promise<void> => {
            await ports.appliedThreadConfigs.record(config);
            await scheduleRetry(config.name, ports);
        },
    );
    await tryStep(
        `Could not record the failed refresh of thread config ${config.name} in its refresh status`,
        async (): Promise<void> => {
            await ports.refreshStatus.recordFailure(config.name, failure.at, describeFailure(failure.error));
        },
    );
}

/**
 * After the thread config's refresh succeeded: records it as applied and its pin as the one its live post was placed
 * for, schedules its next refresh, records the success, and lets its next failure alert moderators again.
 */
async function recordSucceededRefresh(
    config: ThreadConfig,
    result: Readonly<{ startedAt: Date; outcome: ThreadOutcome }>,
    ports: RotationPorts,
): Promise<void> {
    await ports.appliedThreadConfigs.record(config);
    await ports.appliedThreadConfigs.recordPinPlaced(config.name, getPin(config));
    await scheduleNextRefresh(config.name, ports);
    await ports.refreshStatus.recordSuccess(config.name, result.startedAt);
    await ports.threadFailureAlert(config.name).release();
    console.log(`Refresh of thread config ${config.name} finished: ${result.outcome}.`);
}

/**
 * Runs `refresh` of the thread config holding its lock, then records how it went; a skipped refresh leaves that to the
 * one refreshing it.
 */
async function refreshAndRecord(
    config: ThreadConfig,
    ports: RotationPorts,
    refresh: ThreadRefresher,
): Promise<ThreadOutcome> {
    const startedAt = new Date();
    try {
        const outcome = await withThreadLock(config, ports, refresh);
        if (outcome !== "skipped") {
            await recordSucceededRefresh(config, { startedAt, outcome }, ports);
        }

        return outcome;
    } catch (error: unknown) {
        if (error instanceof CancelledPublication) {
            return "skipped";
        }
        await recordFailedRefresh(config, { at: startedAt, error }, ports);
        throw error;
    }
}

/**
 * Runs `refresh` of the thread config holding its lock, then records how it went, as every refresh is (its applied
 * version, its next refresh, its refresh status, and the alert latch; a retry after a failure), alerting moderators on
 * a failure, which it passes on. A skipped refresh leaves the recording to the one under way.
 */
export async function recordedRefresh(
    config: ThreadConfig,
    ports: RotationPorts,
    refresh: ThreadRefresher,
): Promise<ThreadOutcome> {
    return await alertingOnThreadFailure(
        ports,
        config.name,
        async (): Promise<ThreadOutcome> => await refreshAndRecord(config, ports, refresh),
    );
}

/**
 * One thread config's refresh: its live post published, rotated or brought up to date, the thread config recorded as
 * applied, its next refresh scheduled (a retry soon if this one failed), and the outcome recorded in its refresh
 * status. A failure alerts moderators about this thread config; a success lets its next failure alert them again. A
 * paused thread config's refreshes stop instead; an ended one's live post is ended, then its refreshes stop; a deleted
 * one is forgotten.
 */
export async function refreshThreadConfig(configName: string, ports: RotationPorts): Promise<void> {
    await keepRefreshCheckRunning(ports.refreshJobs);
    const config = findThreadConfig(await ports.threadConfigs(), configName);
    if (config === undefined) {
        // forgetThreadConfigs logs it, naming the live post it leaves.
        await forgetThreadConfigs([configName], ports);
        return;
    }

    // A paused thread is refreshed only to finish an ending recorded before it was paused.
    if (
        lifecycleOf(config) === "paused" &&
        !Object.hasOwn(await ports.livePosts.endings(), configName) &&
        !Object.hasOwn(await ports.livePosts.handovers(), configName) &&
        (await ports.journal.read(configName)) === undefined
    ) {
        await stopRefreshing(configName, ports);
        return;
    }

    await recordedRefresh(config, ports, refreshUnlocked);
}

/**
 * The running thread config whose live post `postId` is; undefined when the post is no longer a live post, or its
 * thread is paused, whose live post is not rotated at its comment cap.
 */
async function findRunningThreadOf(postId: string, ports: RotationPorts): Promise<string | undefined> {
    const configName = findConfigNameOfLivePost(await ports.livePosts.all(), postId);
    return configName !== undefined && findRunningThreadConfig(await ports.threadConfigs(), configName) !== undefined
        ? configName
        : undefined;
}

/** A new comment, as its event reports it. */
export interface NewComment {
    readonly postId: string;
    /** The post's comment count as the event reports it; 0 when the event does not say. */
    readonly reportedComments: number;
}

/**
 * The comment cap the commented post has reached; undefined when it has none or is below it. The count the comment's
 * event reports spares a Reddit read for a comment clearly below the cap.
 */
async function findCommentCapReached(comment: NewComment, ports: RotationPorts): Promise<number | undefined> {
    const commentCap = await ports.livePosts.getCommentCap(comment.postId);
    if (commentCap === undefined || isClearlyBelowCommentCap(comment.reportedComments, commentCap)) {
        return undefined;
    }

    const post = await ports.posts.get(comment.postId);
    return post.numberOfComments >= commentCap ? commentCap : undefined;
}

/**
 * After a new comment: if its post is a running thread's live post that has reached its comment cap, its thread config
 * is refreshed now, which rotates it. The count the comment's event reports spares a Reddit read for the many comments
 * clearly below the cap; past that, the post is read for its current count. This runs for every comment, so it logs
 * only a rotation it starts: a paused thread's live post past its cap changes nothing, and logs nothing.
 */
export async function rotateIfCapReached(comment: NewComment, ports: RotationPorts): Promise<void> {
    const commentCap = await findCommentCapReached(comment, ports);
    if (commentCap === undefined) {
        return;
    }

    const configName = await findRunningThreadOf(comment.postId, ports);
    if (configName !== undefined) {
        console.log(
            `Live post ${comment.postId} of thread config ${configName} has reached its comment cap of ${String(commentCap)}.`,
        );
        await refreshThreadConfig(configName, ports);
    }
}

/**
 * A deleted post needs nothing more from a handover: a handover retiring it stops there, and one whose new post it
 * was is forgotten.
 */
async function releaseDeletedPostFromHandovers(postId: string, livePosts: LivePosts): Promise<void> {
    await Promise.all(
        Object.entries(await livePosts.handovers()).map(
            async ([configName, handover]: readonly [string, Handover]): Promise<void> => {
                if (handover.newPostId === postId) {
                    console.log(
                        `Post ${postId} was deleted, so the handover of thread config ${configName} is forgotten.`,
                    );
                    await livePosts.forgetHandover(configName);
                } else if (handover.oldPostId === postId) {
                    console.log(
                        `Post ${postId} was deleted, so the handover of thread config ${configName} will not retire it.`,
                    );
                    // The new post still takes the slot the handover kept for it.
                    const { newPostId, slot } = handover;
                    await livePosts.saveHandover(configName, { newPostId, ...(slot === undefined ? {} : { slot }) });
                }
            },
        ),
    );
}

/** A deleted post needs no ending: an ending of it is forgotten. */
async function releaseDeletedPostFromEndings(postId: string, livePosts: LivePosts): Promise<void> {
    await Promise.all(
        Object.entries(await livePosts.endings()).map(
            async ([configName, ending]: readonly [string, Ending]): Promise<void> => {
                if (ending.postId === postId) {
                    console.log(
                        `Post ${postId} was deleted, so the ending of thread config ${configName} is forgotten.`,
                    );
                    await livePosts.forgetEnding(configName);
                }
            },
        ),
    );
}

/**
 * A deleted or removed post that was a live post stops being recorded, and its comment cap is forgotten; no
 * unfinished handover acts on it any more, and no unfinished ending. Return the former thread name for older pins
 * that did not record it. The next refresh check publishes the replacement.
 */
export async function forgetDeletedPost(postId: string, livePosts: LivePosts): Promise<string | undefined> {
    const configName = findConfigNameOfLivePost(await livePosts.all(), postId);
    if (configName !== undefined) {
        await livePosts.forget([configName], [postId]);
        console.log(
            `Live post ${postId} of thread config ${configName} was removed or deleted, so it is forgotten; the next refresh check, within the hour, publishes its replacement.`,
        );
    }

    await releaseDeletedPostFromHandovers(postId, livePosts);
    await releaseDeletedPostFromEndings(postId, livePosts);
    return configName;
}
