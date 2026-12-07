import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts } from "./composition.js";
import { changeThreadConfigs } from "./configuration/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import type { Moderator } from "./moderators.js";
import { authorise } from "./threadAccess.js";
import type { ThreadsContext } from "./threadAccess.js";
import { answerUnsaved } from "./threadAnswers.js";
import { CONFIRM, THREAD_FORM_PLACES, THREAD_FORM_SETTINGS } from "./threadFields.js";
import type { FieldHelp } from "./threadFields.js";
import { deletedToast, keptToast } from "./threadText.js";
import type { ThreadToken } from "./threadTokens.js";
import { readSubmittedThread, showDelete, showThread } from "./threadViews.js";

// The delete form's submission: deletes a thread through the change path, or keeps it. Deleting forgets the thread;
// its live post stays as it is, pinned and open.

/** A delete form submission, each field as submitted, not yet checked. */
export type DeleteFormEvent = Readonly<{ thread: string | undefined; confirm: string | undefined }>;

async function commitDelete(token: ThreadToken, moderator: Moderator, context: ThreadsContext): Promise<UiResponse> {
    const { configName, fingerprint } = token;
    const outcome = await changeThreadConfigs(
        {
            change: { kind: "delete", configName },
            expected: { kind: "thread", configName, fingerprint },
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
        case "unreadable": {
            const again = async (help: FieldHelp, notice: string | undefined): Promise<UiResponse> =>
                await showThread(configName, { values: undefined, help, notice }, context);
            const reshow = { moderator: moderator.username, configName, what: "deletion" };
            // The delete form has no fields to merge: a conflict shows the thread form as it stands now.
            const merge = (): undefined => undefined;
            return await answerUnsaved(
                outcome,
                { ...reshow, places: THREAD_FORM_PLACES, shown: THREAD_FORM_SETTINGS, again, merge },
                context,
            );
        }
    }
}

/** Deletes or keeps the thread, as chosen; a choice the form never offers shows it again. */
async function decide(
    submission: Readonly<{
        confirm: string | undefined;
        token: ThreadToken;
        current: ThreadConfig;
        moderator: Moderator;
    }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { confirm, token, moderator } = submission;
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
    return await showDelete(submission.current, false, context);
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
