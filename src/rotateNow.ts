import type { UiResponse } from "@devvit/web/shared";
import { rotationPorts } from "./composition.js";
import {
    keptLivePostToast,
    notRunningToast,
    rotateBusyToast,
    rotateChangedToast,
    rotatedNowToast,
    rotateFailedToast,
} from "./lifecycleText.js";
import type { Moderator } from "./moderators.js";
import { rotateThreadNow } from "./rotation/index.js";
import type { RotateNowOutcome } from "./rotation/index.js";
import { authorise } from "./threadAccess.js";
import type { ThreadsContext } from "./threadAccess.js";
import { ROTATE_NOW } from "./threadFields.js";
import { FORM_UNREADABLE_NOTICE } from "./threadText.js";
import { readLivePostToken } from "./threadTokens.js";
import type { LivePostToken } from "./threadTokens.js";
import { findThread, readThreads, showMissing, showRotateNow, showThreads } from "./threadViews.js";

// The Rotate now form's submission: rotates the thread's live post now through rotation's rotateThreadNow, which
// rotates only the live post the form named; or keeps it.

/** A Rotate now form submission, each field as submitted, not yet checked. */
export type RotateNowFormEvent = Readonly<{ livePost: string | undefined; confirm: string | undefined }>;

function answer(outcome: RotateNowOutcome, token: LivePostToken, moderator: Moderator): UiResponse {
    const { configName } = token;
    switch (outcome.kind) {
        case "rotated":
            return { showToast: rotatedNowToast(configName, outcome.published.title) };
        case "changed":
            console.log(
                `u/${moderator.username}'s Rotate now of thread config ${configName} found live post ${token.postId} no longer live; nothing was rotated.`,
            );
            return { showToast: rotateChangedToast(configName) };
        case "busy":
            return { showToast: rotateBusyToast(configName) };
        case "notRunning":
            console.warn(`u/${moderator.username} asked to rotate thread config ${configName}, which is not running.`);
            return { showToast: notRunningToast(configName) };
        case "failed":
            console.error(
                `u/${moderator.username}'s Rotate now of thread config ${configName} failed; the next refresh finishes it:`,
                outcome.error,
            );
            return { showToast: rotateFailedToast(configName) };
    }
}

/** The Rotate now form again, for the thread as it stands now. */
async function showAgain(token: LivePostToken, context: ThreadsContext): Promise<UiResponse> {
    const threads = await readThreads(context);
    const config = findThread(threads, token.configName);
    return config === undefined
        ? await showMissing(threads, token.configName, context)
        : await showRotateNow(config, false, context);
}

/** Rotates or keeps the live post, as chosen; a choice the form never offers shows it again. */
async function decide(
    token: LivePostToken,
    submission: Readonly<{ confirm: string | undefined; moderator: Moderator }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { confirm, moderator } = submission;
    if (confirm === ROTATE_NOW.rotate) {
        const request = { configName: token.configName, livePostId: token.postId, moderator: moderator.username };
        return answer(await rotateThreadNow(request, rotationPorts(context)), token, moderator);
    }

    if (confirm === ROTATE_NOW.keep) {
        console.log(`u/${moderator.username} chose to keep thread config ${token.configName}'s live post.`);
        return { showToast: keptLivePostToast(token.configName) };
    }

    console.warn(
        `u/${moderator.username}'s Rotate now form for thread config ${token.configName} held no choice it offers.`,
    );
    return await showAgain(token, context);
}

/** The Rotate now form's submission. Its live post is read from the form as untrusted; rotation checks it is live. */
export async function onRotateNowForm(event: RotateNowFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "a rotation");
    if (access.kind === "refused") {
        return access.response;
    }

    const token = readLivePostToken(event.livePost);
    if (token === undefined) {
        console.warn(`u/${access.moderator.username} submitted a Rotate now form that names no live post.`);
        return await showThreads(context, FORM_UNREADABLE_NOTICE);
    }

    return await decide(token, { confirm: event.confirm, moderator: access.moderator }, context);
}
