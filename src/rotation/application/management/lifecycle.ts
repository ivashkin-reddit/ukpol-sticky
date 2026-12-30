import { keptTitle, lastChangeOf } from "../../../changes/index.js";
import type { PostRef } from "../../../changes/index.js";
import { fingerprint, isOneOff, lifecycleOf, versionAfterEnd } from "../../../configuration/index.js";
import type { ChangeOutcome, ThreadConfig } from "../../../configuration/index.js";
import type { RotationPorts } from "../../ports.js";
import { endLivePost, finishRecordedEnding } from "../publication/ending.js";
import type { ThreadRefresher } from "../publication/lockedRefresh.js";
import { resumeHandover, rotateLivePost } from "../publication/threadRefresh.js";
import type { ThreadOutcome } from "../publication/threadRefresh.js";
import { recordedRefresh } from "../rotation.js";
import { findRunningThreadConfig, findThreadConfig } from "../scheduling/refreshSchedule.js";
import { requestSoon } from "../scheduling/threadRefreshes.js";

// The lifecycle actions a moderator confirms: each runs in the form's request, under the thread's lock, is recorded as
// a refresh is, and says what happened.

/** A moderator's Rotate now, for the live post the form showed. */
export interface RotateNowRequest {
    readonly configName: string;
    readonly livePostId: string;
    readonly moderator: string;
}

export type RotateNowOutcome =
    | Readonly<{ kind: "busy" }>
    | Readonly<{ kind: "changed" }>
    | Readonly<{ kind: "failed"; error: unknown }>
    | Readonly<{ kind: "notRunning" }>
    | Readonly<{ kind: "rotated"; published: PostRef }>;

/**
 * Rotate now, holding the lock: finishes any unfinished handover, then rotates the live post `livePostId`, if it is
 * still the live post. "unchanged" when it is not: a form delivered again, or a rotation in between. An ending recorded
 * before the thread was started again is finished first, as a refresh finishes it: it retires the post with its final
 * note, and the rotation publishes the replacement, so no rotation leaves a stale ending to retire a later post.
 */
function rotateNowUnlocked(livePostId: string, moderator: string): ThreadRefresher {
    return async (config: ThreadConfig, ports): Promise<ThreadOutcome> => {
        await resumeHandover(config, ports);
        if ((await ports.livePosts.get(config.name)) !== livePostId) {
            return "unchanged";
        }

        await finishRecordedEnding(config.name, ports);
        const stillLive = (await ports.livePosts.get(config.name)) === livePostId;
        await rotateLivePost(stillLive ? await ports.posts.get(livePostId) : undefined, config, {
            ...ports,
            manual: true,
            rotationLog: `Rotating thread config ${config.name}: replacing live post ${livePostId}, because u/${moderator} rotated it now.`,
        });
        return "rotated";
    };
}

async function postRef(postId: string, ports: Pick<RotationPorts, "posts">): Promise<PostRef> {
    const post = await ports.posts.get(postId);
    return { id: post.id, title: keptTitle(post.title) };
}

/** Records a Rotate now in the change history, with the live post it published; returns that post. */
async function recordRotation(request: RotateNowRequest, retired: PostRef, ports: RotationPorts): Promise<PostRef> {
    const published = await postRef((await ports.livePosts.get(request.configName)) ?? request.livePostId, ports);
    await ports.changeHistory.add({
        kind: "rotation",
        at: new Date(ports.now()),
        moderator: request.moderator,
        configName: request.configName,
        retired,
        published,
    });
    return published;
}

/** Runs a Rotate now of the running recurring thread `config`, and says what happened. */
async function runRotateNow(
    config: ThreadConfig,
    request: RotateNowRequest,
    ports: RotationPorts,
): Promise<RotateNowOutcome> {
    // The post the form names is read only once it is the thread's live post; the check under the lock decides.
    if ((await ports.livePosts.get(config.name)) !== request.livePostId) {
        return { kind: "changed" };
    }

    const retired = await postRef(request.livePostId, ports);
    const outcome = await recordedRefresh(config, ports, rotateNowUnlocked(request.livePostId, request.moderator));
    switch (outcome) {
        case "held":
        case "skipped":
            return { kind: "busy" };
        case "rotated":
            return { kind: "rotated", published: await recordRotation(request, retired, ports) };
        case "ended":
        case "published":
        case "resumed":
        case "unchanged":
        case "updated":
            return { kind: "changed" };
    }
}

/**
 * Rotate now: a running recurring thread's live post, the one the form showed, rotated in this request as a scheduled
 * rotation would be, then recorded. Nothing rotates when the post is no longer live, or another refresh is under way.
 * A failed rotation was logged, alerted and given a retry as a failed refresh is; the outcome only says so.
 */
export async function rotateThreadNow(request: RotateNowRequest, ports: RotationPorts): Promise<RotateNowOutcome> {
    const config = findRunningThreadConfig(await ports.threadConfigs(), request.configName);
    if (config === undefined || isOneOff(config)) {
        return { kind: "notRunning" };
    }

    try {
        return await runRotateNow(config, request, ports);
    } catch (error: unknown) {
        return { kind: "failed", error };
    }
}

/** A moderator's End now: the thread as the form opened it, and the final note to end it with. */
export interface EndNowRequest {
    /** The post shown by the confirmation, or null when the thread had no live post. */
    readonly postId: string | null;
    readonly configName: string;
    readonly fingerprint: string;
    readonly finalNote: string;
    readonly moderator: string;
}

type StoredChange = Extract<ChangeOutcome, Readonly<{ kind: "repeated" | "saved" | "unchanged" }>>;

/** A change the change path did not store, and why. */
export type UnsavedChange = Exclude<ChangeOutcome, StoredChange>;

type UnsavedEnding = Readonly<{ kind: "unsaved"; outcome: UnsavedChange }>;

export type EndNowOutcome =
    /** Ended; `livePostEnded` says whether it had a live post to end. */
    | Readonly<{ kind: "ended"; livePostEnded: boolean }>
    | Readonly<{ kind: "endingFailed"; error: unknown }>
    | Readonly<{ kind: "endingLater" }>
    | UnsavedEnding;

/** End now, holding the lock: finishes any unfinished handover, then ends the live post, naming who asked. */
function endNowUnlocked(moderator: string): ThreadRefresher {
    return async (config: ThreadConfig, ports): Promise<ThreadOutcome> => {
        await resumeHandover(config, ports);
        const ended = await endLivePost(config, `because u/${moderator} ended it now`, ports);
        return ended === "ended" ? "ended" : "unchanged";
    };
}

/** Whether the change path stored the change, or found it already stored. */
function isStored(outcome: ChangeOutcome): outcome is StoredChange {
    return outcome.kind === "saved" || outcome.kind === "repeated" || outcome.kind === "unchanged";
}

/** Another moderator changed the thread while the ending was in progress. */
async function endingConflict(current: ThreadConfig, ports: RotationPorts): Promise<UnsavedEnding> {
    const lastChange = lastChangeOf(current.name, await ports.changeHistory.all(), new Date(ports.now()));
    return { kind: "unsaved", outcome: { kind: "conflict", current, lastChange } };
}

/** A pin or an own text edit can hold the lock too. Neither schedules a refresh on release. */
async function deferEnding(configName: string, ports: RotationPorts): Promise<EndNowOutcome> {
    await requestSoon(configName, await ports.refreshJobs.pending(), ports);
    console.log(`Left the ending of thread config ${configName} to its next refresh because its lock was held.`);
    return { kind: "endingLater" };
}

/** Once the ending is saved, a failure to read or retire the live post leaves it for recovery. */
async function endInRequest(request: EndNowRequest, ports: RotationPorts): Promise<EndNowOutcome> {
    try {
        const config = findThreadConfig(await ports.threadConfigs(), request.configName);
        if (config === undefined) {
            return { kind: "ended", livePostEnded: false };
        }

        if (lifecycleOf(config) !== "ended") {
            return await endingConflict(config, ports);
        }

        const outcome = await recordedRefresh(config, ports, endNowUnlocked(request.moderator));
        return outcome === "skipped"
            ? await deferEnding(config.name, ports)
            : { kind: "ended", livePostEnded: outcome === "ended" };
    } catch (error: unknown) {
        return { kind: "endingFailed", error };
    }
}

/**
 * End now: the thread stored as ended, with its final note, through the change path, as the moderator's change; then
 * its live post ended in this request. A change not saved ends nothing. A busy lock leaves the ending to a requested
 * refresh. A failure leaves it to the retry or the hourly check.
 */
export async function endThreadNow(request: EndNowRequest, ports: RotationPorts): Promise<EndNowOutcome> {
    const outcome = await ports.threadConfigChanges({
        change: { kind: "end", configName: request.configName, finalNote: request.finalNote, endedBecause: undefined },
        expected: {
            kind: "thread",
            configName: request.configName,
            fingerprint: request.fingerprint,
            postId: request.postId,
        },
        moderator: request.moderator,
        dropOwnText: false,
    });
    return isStored(outcome) ? await endInRequest(request, ports) : { kind: "unsaved", outcome };
}

/** A moderator's End it first: the thread as the delete form opened it. */
export type EndThenDeleteRequest = Omit<EndNowRequest, "finalNote">;

export type EndThenDeleteOutcome =
    | Readonly<{ kind: "deleted" }>
    /** The ending was left to the next refresh or failed, so the thread stays. */
    | Readonly<{
          kind: "notDeleted";
          ending: Extract<EndNowOutcome, Readonly<{ kind: "endingFailed" | "endingLater" }>>;
      }>
    | UnsavedEnding;

/** A restart or edit while Reddit retired the post must conflict with the deletion. */
async function deleteEnded(
    request: EndThenDeleteRequest,
    ended: ThreadConfig,
    ports: RotationPorts,
): Promise<EndThenDeleteOutcome> {
    const outcome = await ports.threadConfigChanges({
        change: { kind: "delete", configName: request.configName },
        expected: { kind: "thread", configName: request.configName, fingerprint: fingerprint(ended), postId: null },
        moderator: request.moderator,
        dropOwnText: false,
    });
    return isStored(outcome) ? { kind: "deleted" } : { kind: "unsaved", outcome };
}

/**
 * End it first, then delete: End now with the thread's stored final note, then the deletion, only once the ending is
 * done, so a thread is never deleted with its live post half ended.
 */
export async function endThenDelete(
    request: EndThenDeleteRequest,
    ports: RotationPorts,
): Promise<EndThenDeleteOutcome> {
    const stored = findThreadConfig(await ports.threadConfigs(), request.configName);
    if (stored === undefined) {
        return { kind: "deleted" };
    }

    if (fingerprint(stored) !== request.fingerprint) {
        return await endingConflict(stored, ports);
    }

    const finalNote = stored.finalNote ?? "";
    const ending = await endThreadNow({ ...request, finalNote }, ports);
    switch (ending.kind) {
        case "ended":
            return await deleteEnded(request, versionAfterEnd(stored), ports);
        case "endingFailed":
        case "endingLater":
            return { kind: "notDeleted", ending };
        case "unsaved":
            return ending;
    }
}
