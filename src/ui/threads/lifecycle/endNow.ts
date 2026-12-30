import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/views.js";
import { failureKind } from "../../../diagnostics/index.js";
import type { EndNowOutcome } from "../../../rotation/views.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { END_NOW, THREAD_FIELDS } from "../fields/threadFields.js";
import { keptToast, NOT_OFFERED_NOTICE } from "../fields/threadText.js";
import { readLifecycleToken } from "../fields/threadTokens.js";
import type { LifecycleToken } from "../fields/threadTokens.js";
import type { ThreadFormContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import type { Reshow } from "../forms/threadAnswers.js";
import { answerUnsaved } from "../forms/threadAnswers.js";
import { findThread, readSubmittedThread, readThreads, showMissing } from "../forms/threadViews.js";
import type { Opened } from "../forms/threadViews.js";
import { changedPostToast, endedToast, endingPendingToast } from "./lifecycleText.js";
import { showEndNow } from "./lifecycleViews.js";

// The End now form's submission: ends the thread through rotation's endThreadNow, which saves the ending through the
// change path and ends its live post in this request; or keeps it as it is.

/** An End now form submission, each field as submitted, not yet checked. An empty paragraph arrives absent. */
export type EndNowFormEvent = Readonly<{
    thread: string | undefined;
    finalNote: string | undefined;
    confirm: string | undefined;
}>;

/** An End now, as the moderator submitted it. */
interface EndNowSubmission {
    readonly token: LifecycleToken;
    readonly finalNote: string;
    readonly moderator: Moderator;
}

/** The End now form again, over the thread as it stands now, with the moderator's final note. */
async function showAgain(
    submission: EndNowSubmission,
    again: Readonly<{ help: FieldHelp; notice: string | undefined; opened?: Opened }>,
    context: ThreadFormContext<"end">,
): Promise<UiResponse> {
    const threads = await readThreads(context);
    const config = findThread(threads, submission.token.configName);
    return config === undefined
        ? await showMissing(threads, submission.token.configName, context)
        : await showEndNow(config, { unsavedEdits: false, finalNote: submission.finalNote, ...again }, context);
}

/** How the End now form is shown again after an ending that was not saved. It has no fields to merge. */
function reshowEnding(submission: EndNowSubmission, context: ThreadFormContext<"end">): Reshow {
    return {
        moderator: submission.moderator.username,
        configName: submission.token.configName,
        what: "ending",
        places: { finalNote: THREAD_FIELDS.finalNote, lifecycle: THREAD_FIELDS.confirm },
        shown: [THREAD_FIELDS.finalNote],
        again: async (help: FieldHelp, notice: string | undefined): Promise<UiResponse> =>
            await showAgain(submission, { help, notice }, context),
        merge: (): undefined => undefined,
    };
}

async function answer(
    outcome: EndNowOutcome,
    submission: EndNowSubmission,
    context: ThreadFormContext<"end">,
): Promise<UiResponse> {
    const { configName } = submission.token;
    switch (outcome.kind) {
        case "ended":
            return { showToast: endedToast(configName, outcome.livePostEnded) };
        case "endingLater":
            return { showToast: endingPendingToast(configName) };
        case "endingFailed":
            console.error(
                `u/${submission.moderator.username} ended thread config ${configName}, but ending its live post failed; the next refresh finishes it:`,
                failureKind(outcome.error),
            );
            return { showToast: endingPendingToast(configName) };
        case "unsaved":
            if (outcome.outcome.kind === "stale") {
                return { showToast: changedPostToast(configName) };
            }
            return await answerUnsaved(outcome.outcome, reshowEnding(submission, context), context);
    }
}

/** Ends or keeps the thread, as chosen; a choice the form never offers shows it again. */
async function decide(
    submission: EndNowSubmission,
    confirm: string | undefined,
    context: ThreadFormContext<"end">,
): Promise<UiResponse> {
    const { token, moderator } = submission;
    if (confirm === END_NOW.end) {
        const request = {
            configName: token.configName,
            fingerprint: token.fingerprint,
            postId: token.postId,
            finalNote: submission.finalNote,
        };
        const outcome = await context.endThreadNow({ ...request, moderator: moderator.username });
        return await answer(outcome, submission, context);
    }

    if (confirm === END_NOW.keep) {
        console.log(`u/${moderator.username} chose to keep thread config ${token.configName} as it is.`);
        return { showToast: keptToast(token.configName) };
    }

    console.warn(
        `u/${moderator.username}'s End now form for thread config ${token.configName} held no choice it offers.`,
    );
    return await showAgain(submission, { help: {}, notice: NOT_OFFERED_NOTICE, opened: submission.token }, context);
}

/** The End now form's submission. Its thread is read from the form as untrusted and found in the stored list. */
export async function onEndNowForm(event: EndNowFormEvent, context: ThreadFormContext<"end">): Promise<UiResponse> {
    const access = await authorise(context, "an ending");
    if (access.kind === "refused") {
        return access.response;
    }

    const thread = await readSubmittedThread(readLifecycleToken(event.thread), access.moderator, context);
    if (thread.kind === "missing") {
        return thread.response;
    }

    const submission = { token: thread.token, finalNote: event.finalNote ?? "", moderator: access.moderator };
    return await decide(submission, event.confirm, context);
}
