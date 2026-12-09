import { keptTitle } from "../changes/index.js";
import type { PostRef } from "../changes/index.js";
import { isOneOff } from "../configuration/index.js";
import type { ThreadConfig } from "../configuration/index.js";
import type { RotationPorts } from "./ports.js";
import { findRunningThreadConfig } from "./refreshSchedule.js";
import { recordedRefresh } from "./rotation.js";
import { resumeHandover, rotateLivePost } from "./threadRefresh.js";
import type { ThreadOutcome, ThreadRefresher } from "./threadRefresh.js";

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
 * still the live post. "unchanged" when it is not: a form delivered again, or a rotation in between.
 */
function rotateNowUnlocked(livePostId: string, moderator: string): ThreadRefresher {
    return async (config: ThreadConfig, ports): Promise<ThreadOutcome> => {
        await resumeHandover(config, ports);
        if ((await ports.livePosts.get(config.name)) !== livePostId) {
            return "unchanged";
        }

        console.log(
            `Rotating thread config ${config.name}: replacing live post ${livePostId}, because u/${moderator} rotated it now.`,
        );
        await rotateLivePost(await ports.posts.get(livePostId), config, ports);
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
        at: new Date(),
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
    const retired = await postRef(request.livePostId, ports);
    const outcome = await recordedRefresh(config, ports, rotateNowUnlocked(request.livePostId, request.moderator));
    switch (outcome) {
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
