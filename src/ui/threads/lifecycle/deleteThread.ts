import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/views.js";
import type { ThreadConfig } from "../../../configuration/views.js";
import { failureKind } from "../../../diagnostics/index.js";
import type { EndThenDeleteOutcome } from "../../../rotation/views.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { CONFIRM, THREAD_FORM_PLACES, THREAD_FORM_SETTINGS } from "../fields/threadFields.js";
import { deletedToast, keptToast } from "../fields/threadText.js";
import { readLifecycleToken } from "../fields/threadTokens.js";
import type { LifecycleToken } from "../fields/threadTokens.js";
import type { ThreadFormContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import type { Unsaved } from "../forms/threadAnswers.js";
import { answerUnsaved } from "../forms/threadAnswers.js";
import { readSubmittedThread, showThread } from "../forms/threadViews.js";
import { changedPostToast, endedAndDeletedToast, endedNotDeletedToast } from "./lifecycleText.js";
import { showDelete } from "./lifecycleViews.js";

// Plain deletion forgets the settings and leaves any live post alone. End then delete runs through
// rotation's endThenDelete and removes the settings only once the ending is done.

/** A delete form submission, each field as submitted, not yet checked. */
export type DeleteFormEvent = Readonly<{ thread: string | undefined; confirm: string | undefined }>;

/** A deletion, or an ending and deletion, that was not saved: the thread form as it stands now, with why. */
async function answerDeleteUnsaved(
    outcome: Unsaved,
    unsaved: Readonly<{ what: string; configName: string; moderator: Moderator }>,
    context: ThreadFormContext<"deletion">,
): Promise<UiResponse> {
    const { configName } = unsaved;
    if (outcome.kind === "stale") {
        return { showToast: changedPostToast(configName) };
    }
    const again = async (help: FieldHelp, notice: string | undefined): Promise<UiResponse> =>
        await showThread(configName, { values: undefined, help, notice }, context);
    const reshow = { moderator: unsaved.moderator.username, configName, what: unsaved.what };
    // The delete form has no fields to merge: a conflict shows the thread form as it stands now.
    const merge = (): undefined => undefined;
    return await answerUnsaved(
        outcome,
        { ...reshow, places: THREAD_FORM_PLACES, shown: THREAD_FORM_SETTINGS, again, merge },
        context,
    );
}

async function commitDelete(
    token: LifecycleToken,
    moderator: Moderator,
    context: ThreadFormContext<"deletion">,
): Promise<UiResponse> {
    const { configName } = token;
    const outcome = await context.deleteThread({
        configName,
        fingerprint: token.fingerprint,
        postId: token.postId,
        moderator: moderator.username,
    });
    switch (outcome.kind) {
        case "notOffered":
            console.warn(
                `u/${moderator.username}'s delete form for thread config ${configName} held no choice it offers.`,
            );
            return await showDelete(outcome.current, false, context);
        case "saved":
        case "repeated":
        case "unchanged":
            return { showToast: deletedToast(configName) };
        case "busy":
        case "conflict":
        case "refused":
        case "stale":
        case "unreadable":
            return await answerDeleteUnsaved(outcome, { what: "deletion", configName, moderator }, context);
    }
}

/** What End it first answers: the toast, or the thread form again when the ending was not saved. */
async function answerEndFirst(
    outcome: EndThenDeleteOutcome,
    unsaved: Readonly<{ configName: string; moderator: Moderator }>,
    context: ThreadFormContext<"deletion">,
): Promise<UiResponse> {
    const { configName, moderator } = unsaved;
    switch (outcome.kind) {
        case "deleted":
            return { showToast: endedAndDeletedToast(configName) };
        case "notDeleted":
            if (outcome.ending.kind === "endingFailed") {
                console.error(
                    `u/${moderator.username} ended thread config ${configName} to delete it, but ending its live post failed; it was not deleted:`,
                    failureKind(outcome.ending.error),
                );
            }

            return { showToast: endedNotDeletedToast(configName) };
        case "unsaved":
            return await answerDeleteUnsaved(outcome.outcome, { what: "ending and deletion", ...unsaved }, context);
    }
}

/** Ends the thread, then deletes it once the ending is done. */
async function endFirst(
    token: LifecycleToken,
    moderator: Moderator,
    context: ThreadFormContext<"deletion">,
): Promise<UiResponse> {
    const { configName } = token;
    const request = { configName, fingerprint: token.fingerprint, postId: token.postId, moderator: moderator.username };
    return await answerEndFirst(await context.endThenDelete(request), { configName, moderator }, context);
}

/** Deletes or keeps the thread, as chosen; a choice the form does not offer shows it again. */
async function decide(
    submission: Readonly<{
        confirm: string | undefined;
        token: LifecycleToken;
        current: ThreadConfig;
        moderator: Moderator;
    }>,
    context: ThreadFormContext<"deletion">,
): Promise<UiResponse> {
    const { confirm, token, current, moderator } = submission;
    if (confirm === CONFIRM.endThenDelete && token.postId !== null) {
        return await endFirst(token, moderator, context);
    }

    if (confirm === CONFIRM.delete) {
        return await commitDelete(token, moderator, context);
    }

    if (confirm === CONFIRM.keep) {
        console.log(`u/${moderator.username} chose to keep thread config ${token.configName}.`);
        return { showToast: keptToast(token.configName) };
    }

    console.warn(
        `u/${moderator.username}'s delete form for thread config ${token.configName} held no choice it offers.`,
    );
    return await showDelete(current, false, context);
}

/** The delete form's submission. Its thread is read from the form as untrusted and found in the stored list. */
export async function onDeleteForm(
    event: DeleteFormEvent,
    context: ThreadFormContext<"deletion">,
): Promise<UiResponse> {
    const access = await authorise(context, "a thread deletion");
    if (access.kind === "refused") {
        return access.response;
    }

    const thread = await readSubmittedThread(readLifecycleToken(event.thread), access.moderator, context);
    return thread.kind === "missing"
        ? thread.response
        : await decide({ confirm: event.confirm, ...thread, moderator: access.moderator }, context);
}
