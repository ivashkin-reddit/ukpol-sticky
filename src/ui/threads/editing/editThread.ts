import type { UiResponse } from "@devvit/web/shared";
import { isEqual } from "lodash";
import type { Moderator } from "../../../access/views.js";
import { fingerprint, THREAD_INTENTS, lifecycleAfter, chosenIntent } from "../../../configuration/views.js";
import type { ChangeOutcome, ThreadConfig, ThreadSettings, ThreadIntent } from "../../../configuration/views.js";
import { failureKind } from "../../../diagnostics/index.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { settingsValuesOf, THREAD_FORM_PLACES, THREAD_FORM_SETTINGS } from "../fields/threadFields.js";
import type { SettingsValues } from "../fields/threadFields.js";
import { mergeOver } from "../fields/threadMerge.js";
import { readSettings, submittedSettings } from "../fields/threadSettings.js";
import type { SettingsEvent } from "../fields/threadSettings.js";
import {
    finalNoteHint,
    NEXT_FORMS,
    nextFormFailedToast,
    NOT_OFFERED_NOTICE,
    NOTHING_TO_CHANGE,
    repeatedToast,
    savedToast,
} from "../fields/threadText.js";
import { readThreadToken } from "../fields/threadTokens.js";
import type { ThreadToken } from "../fields/threadTokens.js";
import { showPreview } from "../forms/reviewStart.js";
import type { ThreadFormContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import type { MergedReshow, Reshow } from "../forms/threadAnswers.js";
import { answerUnsaved } from "../forms/threadAnswers.js";
import { noticed, readSubmittedThread, showThread } from "../forms/threadViews.js";
import { showDelete, showEndNow, showRotateNow } from "../lifecycle/lifecycleViews.js";
import { showLivePostText, showText } from "./textViews.js";

// The thread form's submission: saves a thread's settings through the change path, then shows the text form, the live
// post text form, or a toast; or opens the delete, End now or Rotate now form without saving. Pause, resume, a sunset
// and Start again are saves that change the thread's lifecycle.

/** A thread form submission, each field as submitted, not yet checked. */
export type ThreadFormEvent = SettingsEvent & Readonly<{ thread: string | undefined; then: string | undefined }>;

/** A save of the settings, as the moderator submitted it. */
interface SettingsSave {
    readonly review: string | undefined;
    readonly moderator: Moderator;
    readonly configName: string;
    readonly then: ThreadIntent;
    readonly values: SettingsValues;
    /** The fields' fingerprints as the form opened, which a form shown again after a conflict merges by. */
    readonly opened: readonly string[];
    /** Whether the thread runs after the save. */
    readonly running: boolean;
    /** The thread's final note, which a save of its settings keeps. */
    readonly finalNote: string | null | undefined;
}

/**
 * The form a save's Then opens. The save already stands, so when the form cannot be shown (Reddit failing to read the
 * live post, say), the answer is the save's toast saying so, not the route's "could not save that change"; the failure
 * goes to the log.
 */
async function openAfterSave(
    submitted: SettingsSave,
    opening: Readonly<{ form: string; toast: string; open: () => Promise<UiResponse> }>,
): Promise<UiResponse> {
    try {
        return await opening.open();
    } catch (error: unknown) {
        console.error(
            `Saved u/${submitted.moderator.username}'s change to thread config ${submitted.configName}, but could not open ${opening.form}:`,
            failureKind(error),
        );
        return { showToast: nextFormFailedToast(opening.toast, opening.form, submitted.configName) };
    }
}

/** What follows a save: the text form or the live post text form when the moderator chose one, otherwise `toast`. */
async function next(submitted: SettingsSave, toast: string, context: ThreadFormContext<"edit">): Promise<UiResponse> {
    const { configName } = submitted;
    switch (submitted.then) {
        case THREAD_INTENTS.saveThenText:
            return await openAfterSave(submitted, {
                form: NEXT_FORMS.text,
                toast,
                open: async (): Promise<UiResponse> => await showText(configName, noticed(toast), context),
            });
        case THREAD_INTENTS.saveThenLivePostText:
            return await openAfterSave(submitted, {
                form: NEXT_FORMS.livePostText,
                toast,
                open: async (): Promise<UiResponse> => await showLivePostText(configName, noticed(toast), context),
            });
        case THREAD_INTENTS.preview:
        case THREAD_INTENTS.save:
        case THREAD_INTENTS.saveAndPause:
        case THREAD_INTENTS.saveAndResume:
        case THREAD_INTENTS.saveAndSunset:
        case THREAD_INTENTS.saveAndCancelSunset:
        case THREAD_INTENTS.saveAndStartAgain:
        case THREAD_INTENTS.rotateNow:
        case THREAD_INTENTS.endNow:
        case THREAD_INTENTS.delete:
            return { showToast: toast };
    }
}

/** How the thread form is shown again: with the moderator's values, or after a conflict merged over the thread now. */
function reshowSettings(submitted: SettingsSave, context: ThreadFormContext<"edit">): Reshow {
    const { configName } = submitted;
    const showWith =
        (values: SettingsValues): Reshow["again"] =>
        async (help: FieldHelp, notice: string | undefined): Promise<UiResponse> =>
            await showThread(configName, { values, help, notice, then: submitted.then }, context);
    return {
        moderator: submitted.moderator.username,
        configName,
        what: "change to the settings",
        places: THREAD_FORM_PLACES,
        shown: THREAD_FORM_SETTINGS,
        again: showWith(submitted.values),
        merge: (current: ThreadConfig): MergedReshow | undefined => {
            const merged = mergeOver({
                submitted: submitted.values,
                current: settingsValuesOf(current),
                opened: submitted.opened,
                fields: THREAD_FORM_SETTINGS,
            });
            return merged === undefined ? undefined : { clashing: merged.clashing, again: showWith(merged.values) };
        },
    };
}

async function answer(
    outcome: ChangeOutcome,
    submitted: SettingsSave,
    context: ThreadFormContext<"edit">,
): Promise<UiResponse> {
    const { configName } = submitted;
    switch (outcome.kind) {
        case "saved":
            return await next(
                submitted,
                outcome.entry.kind === "thread"
                    ? savedToast(outcome.entry, submitted.running) + finalNoteHint(outcome.entry, submitted.finalNote)
                    : repeatedToast(configName),
                context,
            );
        case "repeated":
            return await next(submitted, repeatedToast(configName), context);
        case "unchanged":
            return await next(submitted, NOTHING_TO_CHANGE, context);
        case "busy":
        case "conflict":
        case "refused":
        case "stale":
        case "unreadable":
            return await answerUnsaved(outcome, reshowSettings(submitted, context), context);
    }
}

async function commitSettings(
    request: Readonly<{ token: ThreadToken; settings: ThreadSettings }>,
    submitted: SettingsSave,
    context: ThreadFormContext<"edit">,
): Promise<UiResponse> {
    const { configName } = request.token;
    const outcome = await context.saveOrReview(
        {
            change: { kind: "edit", configName, settings: request.settings },
            expected: { kind: "thread", configName, fingerprint: request.token.fingerprint },
            moderator: submitted.moderator.username,
            dropOwnText: false,
        },
        { review: submitted.review, inspect: submitted.then === THREAD_INTENTS.preview },
    );
    if (outcome.kind === "preview") {
        return showPreview(
            await showThread(
                configName,
                { values: submitted.values, then: submitted.then, help: {}, notice: undefined, opened: request.token },
                context,
            ),
            outcome.data,
            submitted.then === THREAD_INTENTS.preview,
        );
    }
    return await answer(outcome, submitted, context);
}

/**
 * The thread form again, with the moderator's values and Then, after a value it never offers or no usable comment cap,
 * as it opened (see Opened in threadViews.ts).
 */
async function showInvalid(
    submission: ThreadSubmission,
    again: Readonly<{ help: FieldHelp; notice: string | undefined; then: ThreadIntent | undefined }>,
    context: ThreadFormContext<"edit">,
): Promise<UiResponse> {
    const { moderator, token, event } = submission;
    console.warn(
        `u/${moderator.username}'s thread form for thread config ${token.configName} held a value it does not take; showed it again.`,
    );
    return await showThread(token.configName, { values: submittedSettings(event), ...again, opened: token }, context);
}

/** Reads the submitted settings and saves them, with what `then` does to the thread's lifecycle. */
async function saveSettings(
    submission: ThreadSubmission,
    then: ThreadIntent,
    context: ThreadFormContext<"edit">,
): Promise<UiResponse> {
    const { event, token, moderator } = submission;
    const read = readSettings(event);
    if (read.kind === "invalid") {
        return await showInvalid(submission, { ...read, then }, context);
    }

    const settings = { ...read.settings, ...lifecycleAfter(then, submission.current) };
    const saved = {
        review: event.review,
        moderator,
        configName: token.configName,
        values: submittedSettings(event),
        opened: token.fields,
        then,
        running: settings.enabled,
        finalNote: submission.current.finalNote,
    };
    return await commitSettings({ token, settings }, saved, context);
}

/** The thread form's submission, its thread found: what Then chose, opened without saving or saved first. */
type ThreadSubmission = Readonly<{
    event: ThreadFormEvent;
    token: ThreadToken;
    current: ThreadConfig;
    moderator: Moderator;
}>;

/** Opens the delete, End now or Rotate now form, saying whether the thread form held unsaved changes; else saves. */
async function openOrSave(
    submission: ThreadSubmission,
    then: ThreadIntent,
    context: ThreadFormContext<"edit">,
): Promise<UiResponse> {
    const { event, current } = submission;
    const unsaved = !isEqual(submittedSettings(event), settingsValuesOf(current));
    if (then === THREAD_INTENTS.delete) {
        return await showDelete(current, unsaved, context);
    }

    if (then === THREAD_INTENTS.endNow) {
        return await showEndNow(
            current,
            { unsavedEdits: unsaved, finalNote: undefined, help: {}, notice: undefined },
            context,
        );
    }

    if (then === THREAD_INTENTS.rotateNow) {
        return await showRotateNow(current, unsaved, context);
    }

    return await saveSettings(submission, then, context);
}

/**
 * Opens the form a choice that asks first opens, saying whether the thread form held unsaved changes; saves for any
 * other choice; a choice the form may not submit shows it again.
 */
async function actOn(submission: ThreadSubmission, context: ThreadFormContext<"edit">): Promise<UiResponse> {
    const then = chosenIntent(
        submission.current,
        submission.token.fingerprint === fingerprint(submission.current),
        submission.event.then,
    );
    return then === undefined
        ? await showInvalid(submission, { help: {}, notice: NOT_OFFERED_NOTICE, then: undefined }, context)
        : await openOrSave(submission, then, context);
}

/**
 * The thread form's submission. Its thread is read from the form as untrusted and found in the stored list; "Delete… (asks first)",
 * End now and Rotate now open their forms, saying whether the form held unsaved changes; anything else saves first.
 */
export async function onThreadForm(event: ThreadFormEvent, context: ThreadFormContext<"edit">): Promise<UiResponse> {
    const access = await authorise(context, "a thread change");
    if (access.kind === "refused") {
        return access.response;
    }

    const thread = await readSubmittedThread(readThreadToken(event.thread), access.moderator, context);
    if (thread.kind === "missing") {
        return thread.response;
    }

    const { token, current } = thread;
    return await actOn({ event, token, current, moderator: access.moderator }, context);
}
