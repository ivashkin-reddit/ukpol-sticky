import type { UiResponse } from "@devvit/web/shared";
import { isEqual } from "lodash";
import { configurationPorts } from "./composition.js";
import { changeThreadConfigs } from "./configuration/index.js";
import type { ChangeOutcome, ThreadConfig, ThreadSettings } from "./configuration/index.js";
import type { Moderator } from "./moderators.js";
import { authorise } from "./threadAccess.js";
import type { ThreadsContext } from "./threadAccess.js";
import { answerUnsaved } from "./threadAnswers.js";
import type { MergedReshow, Reshow } from "./threadAnswers.js";
import { settingsValuesOf, THEN, THREAD_FORM_PLACES, THREAD_FORM_SETTINGS } from "./threadFields.js";
import type { FieldHelp, SettingsValues } from "./threadFields.js";
import { mergeOver } from "./threadMerge.js";
import { readSettings, submittedSettings } from "./threadSettings.js";
import type { SettingsEvent } from "./threadSettings.js";
import {
    finalNoteHint,
    NEXT_FORMS,
    nextFormFailedToast,
    NOT_OFFERED_NOTICE,
    NOTHING_TO_CHANGE,
    repeatedToast,
    savedToast,
} from "./threadText.js";
import type { ThreadToken } from "./threadTokens.js";
import type { Again } from "./threadViews.js";
import {
    noticed,
    readSubmittedThread,
    showDelete,
    showEndNow,
    showLivePostText,
    showRotateNow,
    showText,
    showThread,
} from "./threadViews.js";

// The thread form's submission: saves a thread's settings through the change path, then shows the text form, the live
// post text form, or a toast; or opens the delete, End now or Rotate now form without saving. Pause, resume, a sunset
// and Start again are saves that change the thread's lifecycle.

/** A thread form submission, each field as submitted, not yet checked. */
export type ThreadFormEvent = SettingsEvent & Readonly<{ thread: string | undefined; then: string | undefined }>;

type Then = (typeof THEN)[keyof typeof THEN];

/** A save of the settings, as the moderator submitted it. */
interface SettingsSave {
    readonly moderator: Moderator;
    readonly configName: string;
    readonly then: Then;
    readonly values: SettingsValues;
    /** The fields' fingerprints as the form opened, which a form shown again after a conflict merges by. */
    readonly opened: readonly string[];
    /** Whether the thread runs after the save. */
    readonly running: boolean;
    /** The thread's final note, which a save of its settings keeps. */
    readonly finalNote: string | null | undefined;
}

type Lifecycle = Pick<ThreadSettings, "enabled" | "ended" | "sunset">;

/**
 * Whether the thread runs after the save, and its lifecycle marks: Then decides a pause, resume, sunset or start again;
 * otherwise they stay as stored. The edit rebuilds the thread config from the settings it carries, so the marks are
 * always given.
 */
export function lifecycleAfter(then: Then, current: ThreadConfig): Lifecycle {
    const ended = current.ended === true ? { ended: true } : {};
    const stored: Lifecycle = {
        enabled: current.enabled,
        ...ended,
        ...(current.sunset === true ? { sunset: true } : {}),
    };
    switch (then) {
        case THEN.saveAndPause:
            return { ...stored, enabled: false };
        case THEN.saveAndResume:
            return { ...stored, enabled: true };
        case THEN.saveAndSunset:
            return { ...stored, sunset: true };
        case THEN.saveAndCancelSunset:
            return { enabled: current.enabled, ...ended };
        case THEN.saveAndStartAgain:
            return { enabled: true };
        case THEN.save:
        case THEN.saveThenText:
        case THEN.saveThenLivePostText:
        case THEN.rotateNow:
        case THEN.endNow:
        case THEN.delete:
            return stored;
    }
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
            error,
        );
        return { showToast: nextFormFailedToast(opening.toast, opening.form, submitted.configName) };
    }
}

/** What follows a save: the text form or the live post text form when the moderator chose one, otherwise `toast`. */
async function next(submitted: SettingsSave, toast: string, context: ThreadsContext): Promise<UiResponse> {
    const { configName } = submitted;
    switch (submitted.then) {
        case THEN.saveThenText:
            return await openAfterSave(submitted, {
                form: NEXT_FORMS.text,
                toast,
                open: async (): Promise<UiResponse> => await showText(configName, noticed(toast), context),
            });
        case THEN.saveThenLivePostText:
            return await openAfterSave(submitted, {
                form: NEXT_FORMS.livePostText,
                toast,
                open: async (): Promise<UiResponse> => await showLivePostText(configName, noticed(toast), context),
            });
        case THEN.save:
        case THEN.saveAndPause:
        case THEN.saveAndResume:
        case THEN.saveAndSunset:
        case THEN.saveAndCancelSunset:
        case THEN.saveAndStartAgain:
        case THEN.rotateNow:
        case THEN.endNow:
        case THEN.delete:
            return { showToast: toast };
    }
}

/** How the thread form is shown again: with the moderator's values, or after a conflict merged over the thread now. */
function reshowSettings(submitted: SettingsSave, context: ThreadsContext): Reshow {
    const { configName } = submitted;
    const showWith =
        (values: SettingsValues): Reshow["again"] =>
        async (help: FieldHelp, notice: string | undefined): Promise<UiResponse> =>
            await showThread(configName, { values, help, notice }, context);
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

async function answer(outcome: ChangeOutcome, submitted: SettingsSave, context: ThreadsContext): Promise<UiResponse> {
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
    context: ThreadsContext,
): Promise<UiResponse> {
    const { configName, fingerprint } = request.token;
    const outcome = await changeThreadConfigs(
        {
            change: { kind: "edit", configName, settings: request.settings },
            expected: { kind: "thread", configName, fingerprint },
            moderator: submitted.moderator.username,
            dropOwnText: false,
        },
        configurationPorts(context),
    );
    return await answer(outcome, submitted, context);
}

/** The thread form again, with the moderator's values, after a value it never offers or no usable comment cap. */
async function showInvalid(
    submitted: Readonly<{ moderator: Moderator; configName: string; values: SettingsValues }>,
    again: Omit<Again<never>, "values">,
    context: ThreadsContext,
): Promise<UiResponse> {
    console.warn(
        `u/${submitted.moderator.username}'s thread form for thread config ${submitted.configName} held a value it does not take; showed it again.`,
    );
    return await showThread(submitted.configName, { values: submitted.values, ...again }, context);
}

/** Reads the submitted settings and saves them. */
async function saveSettings(submission: ThreadSubmission, context: ThreadsContext): Promise<UiResponse> {
    const { event, token, moderator } = submission;
    const submitted = {
        moderator,
        configName: token.configName,
        values: submittedSettings(event),
        opened: token.fields,
    };
    const read = readSettings(event);
    const then = Object.values(THEN).find((candidate: Then): boolean => candidate === event.then);
    if (read.kind === "invalid" || then === undefined) {
        const again = read.kind === "invalid" ? read : { help: {}, notice: NOT_OFFERED_NOTICE };
        return await showInvalid(submitted, { ...again, opened: token }, context);
    }

    const settings = { ...read.settings, ...lifecycleAfter(then, submission.current) };
    const saved = { ...submitted, then, running: settings.enabled, finalNote: submission.current.finalNote };
    return await commitSettings({ token, settings }, saved, context);
}

/** The thread form's submission, its thread found: what Then chose, opened without saving or saved first. */
type ThreadSubmission = Readonly<{
    event: ThreadFormEvent;
    token: ThreadToken;
    current: ThreadConfig;
    moderator: Moderator;
}>;

/**
 * Opens the form a choice that asks first opens, saying whether the thread form held unsaved changes; saves for any
 * other choice.
 */
async function actOn(submission: ThreadSubmission, context: ThreadsContext): Promise<UiResponse> {
    const { event, current } = submission;
    const unsaved = !isEqual(submittedSettings(event), settingsValuesOf(current));
    if (event.then === THEN.delete) {
        return await showDelete(current, unsaved, context);
    }

    if (event.then === THEN.endNow) {
        return await showEndNow(
            current,
            { unsavedEdits: unsaved, finalNote: undefined, help: {}, notice: undefined },
            context,
        );
    }

    if (event.then === THEN.rotateNow) {
        return await showRotateNow(current, unsaved, context);
    }

    return await saveSettings(submission, context);
}

/**
 * The thread form's submission. Its thread is read from the form as untrusted and found in the stored list; "Delete… (asks first)",
 * End now and Rotate now open their forms, saying whether the form held unsaved changes; anything else saves first.
 */
export async function onThreadForm(event: ThreadFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "a thread change");
    if (access.kind === "refused") {
        return access.response;
    }

    const thread = await readSubmittedThread(event.thread, access.moderator, context);
    if (thread.kind === "missing") {
        return thread.response;
    }

    const { token, current } = thread;
    return await actOn({ event, token, current, moderator: access.moderator }, context);
}
