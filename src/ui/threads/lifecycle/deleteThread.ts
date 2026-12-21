import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/index.js";
import { configurationPorts, rotationPorts } from "../../../composition/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { changeThreadConfigs, fingerprint } from "../../../configuration/index.js";
import { endThenDelete, readLivePost } from "../../../rotation/index.js";
import type { EndThenDeleteOutcome } from "../../../rotation/index.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { CONFIRM, THREAD_FORM_PLACES, THREAD_FORM_SETTINGS } from "../fields/threadFields.js";
import { deletedToast, keptToast } from "../fields/threadText.js";
import type { ThreadToken } from "../fields/threadTokens.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import type { Unsaved } from "../forms/threadAnswers.js";
import { answerUnsaved } from "../forms/threadAnswers.js";
import { readSubmittedThread, showThread } from "../forms/threadViews.js";
import { offersPlainDelete } from "./deleteForm.js";
import { endedAndDeletedToast, endedNotDeletedToast } from "./lifecycleText.js";
import { showDelete } from "./lifecycleViews.js";

// The delete form's submission: deletes a thread through the change path, or keeps it. Deleting forgets the thread;
// its live post stays as it is, pinned and open. Or ends it first, through rotation's endThenDelete, deleting it only
// once the ending is done.

/** A delete form submission, each field as submitted, not yet checked. */
export type DeleteFormEvent = Readonly<{ thread: string | undefined; confirm: string | undefined }>;

/** A deletion, or an ending and deletion, that was not saved: the thread form as it stands now, with why. */
async function answerDeleteUnsaved(
    outcome: Unsaved,
    unsaved: Readonly<{ what: string; configName: string; moderator: Moderator }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { configName } = unsaved;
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

async function commitDelete(token: ThreadToken, moderator: Moderator, context: ThreadsContext): Promise<UiResponse> {
    const { configName } = token;
    const outcome = await changeThreadConfigs(
        {
            change: { kind: "delete", configName },
            expected: { kind: "thread", configName, fingerprint: token.fingerprint },
            moderator: moderator.username,
            dropOwnText: false,
        },
        configurationPorts(context),
    );
    switch (outcome.kind) {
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
    context: ThreadsContext,
): Promise<UiResponse> {
    const { configName, moderator } = unsaved;
    switch (outcome.kind) {
        case "deleted":
            return { showToast: endedAndDeletedToast(configName) };
        case "notDeleted":
            if (outcome.ending.kind === "endingFailed") {
                console.error(
                    `u/${moderator.username} ended thread config ${configName} to delete it, but ending its live post failed; it was not deleted:`,
                    outcome.ending.error,
                );
            }

            return { showToast: endedNotDeletedToast(configName) };
        case "unsaved":
            return await answerDeleteUnsaved(outcome.outcome, { what: "ending and deletion", ...unsaved }, context);
    }
}

/** Ends the thread, then deletes it once the ending is done. */
async function endFirst(token: ThreadToken, moderator: Moderator, context: ThreadsContext): Promise<UiResponse> {
    const { configName } = token;
    const request = { configName, fingerprint: token.fingerprint, moderator: moderator.username };
    return await answerEndFirst(
        await endThenDelete(request, rotationPorts(context)),
        { configName, moderator },
        context,
    );
}

/**
 * Whether the delete form's handler takes a plain delete: from a form opened on the thread as it stands, only where the
 * form offers one now; a stale form's is left to the change path, which answers it as a conflict naming who changed it.
 */
async function takesPlainDelete(token: ThreadToken, current: ThreadConfig, context: ThreadsContext): Promise<boolean> {
    if (token.fingerprint !== fingerprint(current)) {
        return true;
    }

    return offersPlainDelete(current, (await readLivePost(current.name, rotationPorts(context))) !== undefined);
}

/** Deletes or keeps the thread, as chosen; a choice the form does not offer shows it again. */
async function decide(
    submission: Readonly<{
        confirm: string | undefined;
        token: ThreadToken;
        current: ThreadConfig;
        moderator: Moderator;
    }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { confirm, token, current, moderator } = submission;
    if (confirm === CONFIRM.endThenDelete) {
        return await endFirst(token, moderator, context);
    }

    if (confirm === CONFIRM.delete && (await takesPlainDelete(token, current, context))) {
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
export async function onDeleteForm(event: DeleteFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "a thread deletion");
    if (access.kind === "refused") {
        return access.response;
    }

    const thread = await readSubmittedThread(event.thread, access.moderator, context);
    return thread.kind === "missing"
        ? thread.response
        : await decide({ confirm: event.confirm, ...thread, moderator: access.moderator }, context);
}
