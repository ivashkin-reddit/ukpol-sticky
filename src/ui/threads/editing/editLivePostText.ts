import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/index.js";
import { rotationPorts } from "../../../composition/index.js";
import { THREAD_LIMITS } from "../../../configuration/index.js";
import { setOwnText } from "../../../rotation/index.js";
import type { OwnTextOutcome } from "../../../rotation/index.js";
import { FORM_UNREADABLE_NOTICE } from "../../shared/displayText.js";
import { THREAD_FIELDS } from "../fields/threadFields.js";
import {
    describeConflict,
    EMPTY_TEXT_HELP,
    noLivePostNotice,
    NOTHING_TO_CHANGE,
    ownTextToast,
    REDDIT_REFUSED_NOTICE,
    rotatedNotice,
    rotatingToast,
    tooLongHelp,
} from "../fields/threadText.js";
import { readLivePostToken } from "../fields/threadTokens.js";
import type { LivePostToken } from "../fields/threadTokens.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import { noticed, showThread, showThreads } from "../forms/threadViews.js";
import { showLivePostText, showLivePostTextOf } from "./textViews.js";

// The live post text form's submission: one live post's own text, set by rotation holding the thread's lock, and kept
// by refreshes until the post rotates. When the post rotated or its text changed since the form opened, the form
// comes back with the moderator's text and says what happened.

/** A live post text form submission, each field as submitted, not yet checked. An empty paragraph arrives absent. */
export type LivePostTextFormEvent = Readonly<{ livePost: string | undefined; text: string | undefined }>;

/** An own text as the moderator submitted it. */
interface OwnTextSubmission {
    readonly moderator: Moderator;
    readonly token: LivePostToken;
    readonly text: string;
}

/** Why the text cannot be saved as it is: empty, or longer than a post can hold; undefined when it can. */
function textProblem(text: string): string | undefined {
    if (text === "") {
        return EMPTY_TEXT_HELP;
    }

    return text.length > THREAD_LIMITS.body ? tooLongHelp(text.length, THREAD_LIMITS.body) : undefined;
}

/** The form again for the thread's live post as it is now, with the moderator's text and `notice`. */
async function showAgain(submitted: OwnTextSubmission, notice: string, context: ThreadsContext): Promise<UiResponse> {
    return await showLivePostText(
        submitted.token.configName,
        { values: submitted.text, help: {}, notice, opened: submitted.token },
        context,
    );
}

async function answerRotated(
    outcome: Extract<OwnTextOutcome, Readonly<{ kind: "rotated" }>>,
    submitted: OwnTextSubmission,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { configName } = submitted.token;
    console.log(
        `u/${submitted.moderator.username}'s text for thread config ${configName}'s live post ${submitted.token.postId} was not set: the post rotated; showed the form again.`,
    );
    return outcome.livePost === undefined
        ? await showThread(configName, noticed(noLivePostNotice(configName)), context)
        : showLivePostTextOf(configName, outcome.livePost, {
              values: submitted.text,
              help: {},
              notice: rotatedNotice(configName),
          });
}

async function answer(
    outcome: OwnTextOutcome,
    submitted: OwnTextSubmission,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { configName } = submitted.token;
    switch (outcome.kind) {
        case "set":
            return { showToast: ownTextToast(configName) };
        case "unchanged":
            return { showToast: NOTHING_TO_CHANGE };
        case "busy":
            console.log(
                `u/${submitted.moderator.username}'s text for thread config ${configName}'s live post waited on a rotation; showed the form again.`,
            );
            return await showAgain(submitted, rotatingToast(configName), context);
        case "rotated":
            return await answerRotated(outcome, submitted, context);
        case "changed":
            console.warn(
                `u/${submitted.moderator.username}'s text for thread config ${configName}'s live post ${outcome.livePost.postId} met a change made since its form opened; showed the form again.`,
            );
            return showLivePostTextOf(configName, outcome.livePost, {
                values: submitted.text,
                help: {},
                notice: describeConflict(outcome.lastChange),
            });
        case "failed":
            return await showAgain(submitted, REDDIT_REFUSED_NOTICE, context);
    }
}

/** Sets the submitted text as the live post's own text; text that cannot be saved shows the form again. */
async function saveOwnText(submitted: OwnTextSubmission, context: ThreadsContext): Promise<UiResponse> {
    const { token, text } = submitted;
    const problem = textProblem(text);
    if (problem !== undefined) {
        const again = { values: text, help: { [THREAD_FIELDS.text]: problem }, notice: undefined, opened: token };
        return await showLivePostText(token.configName, again, context);
    }

    const outcome = await setOwnText(
        {
            configName: token.configName,
            postId: token.postId,
            expectedFingerprint: token.fingerprint,
            text,
            moderator: submitted.moderator.username,
        },
        rotationPorts(context),
    );
    return await answer(outcome, submitted, context);
}

/**
 * The live post text form's submission. The live post it names is read from the form as untrusted; rotation checks it
 * is still the thread's live post, showing the text the form was opened with, before setting anything.
 */
export async function onLivePostTextForm(event: LivePostTextFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "a live post text change");
    if (access.kind === "refused") {
        return access.response;
    }

    const token = readLivePostToken(event.livePost);
    if (token === undefined) {
        console.warn(`u/${access.moderator.username} submitted a live post text form that names no live post.`);
        return await showThreads(context, FORM_UNREADABLE_NOTICE);
    }

    return await saveOwnText({ moderator: access.moderator, token, text: event.text ?? "" }, context);
}
