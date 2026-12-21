import { describeThreadAction } from "./changes/index.js";
import type { Change, ReplaceEntry, ThreadEntry } from "./changes/index.js";
import { describeFields, getPin, isOneOff, lifecycleOf } from "./configuration/index.js";
import type { ThreadConfig, ThreadLifecycle } from "./configuration/index.js";
import type { LivePostView, OwnTextRecord } from "./rotation/index.js";
import { formatUtc } from "./statusText.js";

// The threads forms' wording, in CONTEXT.md's terms: toasts, notices and the lines that describe a thread.

export const PERMISSION_TOAST =
    "Managing threads with Sticky Manager needs the Everything or Posts moderator permission.";
export const BUSY_TOAST = "Sticky Manager is busy with other changes. Try again.";
export const NOTHING_TO_CHANGE = "Nothing to change.";
export const NO_THREADS = "No managed threads yet.";
export const UNREADABLE_NOTICE =
    "Sticky Manager can't read its stored thread configs. Restore the latest backup with Import.";
export const CHOOSE_NOTICE = "Choose a thread, Add a thread, Import thread configs or Help.";
/** A form whose identity does not read: no form Sticky Manager shows sends one. */
export const FORM_UNREADABLE_NOTICE = "Sticky Manager could not read that form. Open it again from here.";
/** A choice no form offers: only a changed client sends one. */
export const NOT_OFFERED_NOTICE = "Some choices were not ones this form offers. Check them and save again.";
export const OWN_TEXT_CHOICE_NOTICE = "This live post has its own text: choose below whether the new body replaces it.";
export const REDDIT_REFUSED_NOTICE = "Reddit refused the edit. Try again.";
export const CAP_HELP = "Set a whole number of comments, 1 or more.";
/** A body or a live post's text left empty: the forms require one. */
export const EMPTY_TEXT_HELP = "This can't be empty.";

/** Who the forms name for a change no moderator made. */
const APP_NAME = "Sticky Manager";

export function notModeratorToast(subredditName: string): string {
    return `Only moderators of r/${subredditName} can manage threads with Sticky Manager.`;
}

export function rotatingToast(configName: string): string {
    return `${configName} is rotating. Save again in a moment.`;
}

export function deletedToast(configName: string): string {
    return `Deleted ${configName}. Its live post stays pinned and open.`;
}

export function keptToast(configName: string): string {
    return `Kept ${configName}.`;
}

export function ownTextToast(configName: string): string {
    return `Set the text of ${configName}'s live post. Refreshes keep it until the next rotation.`;
}

function changedFields(entry: ThreadEntry): string {
    return describeFields(entry.fields.map((field): string => field.field));
}

/** " Also saved its title." when a lifecycle change saved other fields too; empty when it saved none. */
function alsoSaved(entry: ThreadEntry): string {
    return entry.fields.length === 0 ? "" : ` Also saved its ${changedFields(entry)}.`;
}

/** The toast after a saved thread change; `running` says whether the thread runs after it. */
export function savedToast(entry: ThreadEntry, running: boolean): string {
    switch (entry.action) {
        // End now has its own toasts; a thread form save never ends a thread.
        case "ended":
            return `Ended ${entry.configName}.`;
        case "startedAgain":
            return `Started ${entry.configName} again: its new live post appears in a few seconds.`;
        case "sunsetSet":
            return `Saved ${entry.configName}: it ends at its next rotation instead of rotating.${alsoSaved(entry)}`;
        case "sunsetCancelled":
            return `Cancelled ${entry.configName}'s sunset: it rotates as before.${alsoSaved(entry)}`;
        case "added":
            return running
                ? `Added ${entry.configName}; its first live post appears in a few seconds.`
                : `Added ${entry.configName}, paused.`;
        case "paused":
            return entry.fields.length === 0
                ? `Paused ${entry.configName}. Its live post stays pinned and open.`
                : `Paused ${entry.configName}, and saved its ${changedFields(entry)} for when it resumes. Its live post stays pinned and open.`;
        case "resumed":
            return entry.fields.length === 0
                ? `Resumed ${entry.configName}. Its live post updates in a few seconds.`
                : `Resumed ${entry.configName}, and changed its ${changedFields(entry)}. Its live post updates in a few seconds.`;
        case "deleted":
            return deletedToast(entry.configName);
        case "changed":
            return running
                ? `Saved ${entry.configName}: ${changedFields(entry)}. Its live post updates in a few seconds.`
                : `Saved ${entry.configName}: ${changedFields(entry)}. It applies when the thread resumes.`;
    }
}

/** Then's choice that opens the text form, which the sunset toast's hint quotes too. */
export const TEXT_FORM_CHOICE = "Save, then open the text form (body, end note, final note)";

/**
 * What a thread form's saved toast adds after a sunset is set on a thread with no final note, whose ending would then
 * pin none: where to add one, as the final note is edited on the text form. Nothing otherwise.
 */
export function finalNoteHint(entry: ThreadEntry, finalNote: string | null | undefined): string {
    return entry.action === "sunsetSet" && (finalNote ?? "") === ""
        ? ` It has no final note; to add one, open it again and choose "${TEXT_FORM_CHOICE}".`
        : "";
}

/** The toast after a saved text whose live post keeps its own text: the new body waits for the next rotation. */
export function keptOwnTextToast(entry: ThreadEntry): string {
    return `Saved ${entry.configName}: ${changedFields(entry)}. Its live post keeps its own text until it rotates.`;
}

/** How a toast or log line names the forms a thread form's Then opens after its save. */
export const NEXT_FORMS = { text: "the text form", livePostText: "the live post's text form" } as const;

/** The toast after a save whose next form could not open: the save's own toast, then how to open it again. */
export function nextFormFailedToast(toast: string, form: string, configName: string): string {
    return `${toast} Sticky Manager could not open ${form}; open ${configName} again from Sticky Manager threads.`;
}

/** The toast after a change delivered again, which the first delivery already made. */
export function repeatedToast(configName: string): string {
    return `Saved ${configName}.`;
}

/** The notice for a form whose thread was deleted since it was opened. */
export function deletedNotice(configName: string): string {
    return `${configName} was deleted since this form was opened.`;
}

export function noLivePostNotice(configName: string): string {
    return `${configName} has no live post now.`;
}

/** The notice for a live post text form whose post rotated since it was opened. */
export function rotatedNotice(configName: string): string {
    return `${configName}'s live post rotated since you opened this form. Your text is below for its new live post; save again to apply it.`;
}

/** The help beside a text too long to save. */
export function tooLongHelp(length: number, limit: number): string {
    return `This is ${length.toLocaleString("en")} characters; at most ${limit.toLocaleString("en")} fit.`;
}

function describeReplacement(entry: ReplaceEntry): string {
    switch (entry.source) {
        case "pauseAll":
            return "paused all running threads";
        case "import":
            return "imported thread configs";
        case "restore":
            return "restored the thread configs";
        case "configPage":
            return "applied stickymgr/config";
    }
}

/** What a change that names a thread did to it, as a conflict notice says it. */
function describeChangeTo(change: Change): string {
    switch (change.kind) {
        case "thread":
            return describeThreadAction(change.action, change.configName);
        case "rotation":
            return "rotated this thread now";
        case "ownText":
            return `set the text of ${change.configName}'s live post`;
        case "replace":
            return describeReplacement(change);
        case "move":
        case "pin":
            return "changed this thread";
    }
}

function describeWho(change: Change): string {
    return "moderator" in change && change.moderator !== undefined ? `u/${change.moderator}` : APP_NAME;
}

/** The notice a form shows again with when another change landed since it was opened. */
function describeConflictWith(lastChange: Change | undefined, tail: string): string {
    if (lastChange === undefined) {
        return `Another moderator changed this thread ${tail}`;
    }

    return `${describeWho(lastChange)} ${describeChangeTo(lastChange)} at ${formatUtc(lastChange.at)} ${tail}`;
}

export function describeConflict(lastChange: Change | undefined): string {
    return describeConflictWith(lastChange, "since you opened it. Your values are below; save again to apply them.");
}

/** A form shown again merged: it shows the other change, with the moderator's own changes kept. */
export function describeMergedConflict(lastChange: Change | undefined): string {
    return describeConflictWith(
        lastChange,
        "since you opened it. The form shows that change, with your own changes kept; save again to apply them.",
    );
}

/** What makes a running thread's live post due: its schedule, a one-off thread's limits, or its comment cap. */
function describeSchedule(config: ThreadConfig): string {
    if (isOneOff(config)) {
        const limits = [
            ...(config.ageLimit == null ? [] : [`${String(config.ageLimit)} hours after its post`]),
            ...(config.maxComments == null ? [] : [`at ${String(config.maxComments)} comments`]),
        ];
        return `one-off: ends ${limits.join(" or ")}`;
    }

    if (config.frequency === undefined) {
        return "at its comment cap";
    }

    if (config.frequency === "monthly") {
        return `monthly ${config.monthly ?? ""} at ${config.postTime ?? ""} UTC`;
    }
    const day =
        config.frequency === "daily"
            ? "daily"
            : `${config.frequency.slice(0, 1).toUpperCase()}${config.frequency.slice(1)}`;
    return `${day} ${config.postTime ?? ""} UTC`;
}

function describePin(config: ThreadConfig): string {
    const pin = getPin(config);
    switch (pin.kind) {
        case "slot":
            return `slot ${String(pin.slot)}`;
        case "keepSlot":
            return "keeps its slot";
        case "none":
            return "not pinned";
    }
}

const SUNSET_NOTE = "sunset: ends at its next rotation";

/**
 * One line of the threads form: "regular-mt: running, Sundays 16:00 UTC, slot 1", "wc-01: paused" or "budget: ended",
 * with a sunset noted.
 */
export function describeThreadLine(config: ThreadConfig): string {
    const sunset = config.sunset === true ? [SUNSET_NOTE] : [];
    switch (lifecycleOf(config)) {
        case "ended":
            return `${config.name}: ended`;
        case "running":
            return [`${config.name}: running`, describeSchedule(config), describePin(config), ...sunset].join(", ");
        case "paused":
            return [`${config.name}: paused`, ...sunset].join(", ");
    }
}

/** Who set a live post's own text, and when. */
export function describeOwnText(record: OwnTextRecord): string {
    return `has its own text (u/${record.moderator}, ${formatUtc(record.at)})`;
}

/** What the thread form's first line says of each lifecycle, with a live post and without one. */
const LIFECYCLE_LINES: Readonly<Record<ThreadLifecycle, Readonly<{ withPost: string; withoutPost: string }>>> = {
    running: {
        withPost: "Running.",
        withoutPost: "Running. It has no live post yet: one is published at its next refresh.",
    },
    paused: {
        withPost: "Paused. Its live post stays pinned and open until it resumes.",
        withoutPost: "Paused. It has no live post.",
    },
    ended: {
        withPost:
            "Ended. Its live post is still being ended: it gets its final note and is unpinned and locked at its next refresh.",
        withoutPost: "Ended. It has no live post; Save and start again publishes a new one.",
    },
};

/** The thread form's first line: the thread's lifecycle, and its live post. */
export function describeLivePost(view: LivePostView | undefined, config: ThreadConfig): string {
    const lines = LIFECYCLE_LINES[lifecycleOf(config)];
    if (view === undefined) {
        return lines.withoutPost;
    }

    const state = lines.withPost;

    const ownText = view.ownText === undefined ? "" : ` It ${describeOwnText(view.ownText)}.`;
    const comments =
        config.maxComments == null
            ? `${String(view.numberOfComments)} comments`
            : `${String(view.numberOfComments)} of ${String(config.maxComments)} comments`;
    return `${state} Live post: "${view.title}", ${comments}.${ownText}`;
}
