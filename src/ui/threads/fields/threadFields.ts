import { getPin } from "../../../configuration/index.js";
import type { ThreadConfig, ThreadField, ThreadLifecycle } from "../../../configuration/index.js";

// The threads forms' vocabulary: each form's name as devvit.json declares it, each field's name as a submission keys
// its value, the values each choice submits, and the values a form shown again carries. The layouts and the handlers
// in threads.ts share it.

export const THREAD_FORM_NAMES = {
    threads: "threadsForm",
    thread: "threadForm",
    text: "threadTextForm",
    livePostText: "livePostTextForm",
    delete: "deleteThreadForm",
    endNow: "endNowForm",
    rotateNow: "rotateNowForm",
    add: "addThreadForm",
    import: "importForm",
    importSummary: "importSummaryForm",
} as const;

export const THREAD_FIELDS = {
    open: "open",
    threads: "threads",
    thread: "thread",
    name: "name",
    title: "title",
    frequency: "frequency",
    monthly: "monthly",
    postTime: "postTime",
    maxComments: "maxComments",
    ageLimit: "ageLimit",
    pin: "pin",
    lockOnRefresh: "lockOnRefresh",
    then: "then",
    start: "start",
    body: "body",
    endNote: "endNote",
    finalNote: "finalNote",
    ownText: "ownText",
    livePost: "livePost",
    text: "text",
    confirm: "confirm",
    source: "source",
    yaml: "yaml",
    summaryOf: "summaryOf",
    changes: "changes",
    next: "next",
} as const;

/** The threads form's Open choices: a thread, by name after the prefix, or an action. */
export const OPEN = { thread: "thread:", add: "action:add", import: "action:import", help: "action:help" } as const;
/** The thread form's Then choices: every one but those that ask first (Rotate now, End now, Delete) saves first. */
export const THEN = {
    save: "save",
    preview: "preview",
    saveThenText: "save-text",
    saveThenLivePostText: "save-live-post-text",
    saveAndPause: "save-pause",
    saveAndResume: "save-resume",
    saveAndSunset: "save-sunset",
    saveAndCancelSunset: "save-cancel-sunset",
    saveAndStartAgain: "save-start-again",
    rotateNow: "rotate-now",
    endNow: "end-now",
    delete: "delete",
} as const;
/** The Frequency choice for no schedule: the thread rotates only at its comment cap. */
export const FREQUENCY_ONLY_CAP = "comment-cap";
/** The Pin choices besides a slot, which submits its number. */
export const PIN = { none: "none", keep: "keep" } as const;
export const START = { running: "running", paused: "paused" } as const;
export const OWN_TEXT = { replace: "replace", keep: "keep" } as const;
export const CONFIRM = { endThenDelete: "end-then-delete", delete: "delete", keep: "keep" } as const;
export const END_NOW = { end: "end", keep: "keep" } as const;
export const ROTATE_NOW = { rotate: "rotate", keep: "keep" } as const;
/** The import form's Source choices: the pasted text, or a backup revision by its ID after the prefix. */
export const START_FRESH = "fresh";
export const SOURCE_PASTE = "paste";
export const REVISION_PREFIX = "rev:";
export const NEXT = { replace: "replace", again: "again" } as const;

/** Where a form shows a problem with a thread config field: the form field beside it, by the field the problem names. */
export type ProblemPlaces = Readonly<Partial<Record<ThreadField | "then", string>>>;

/**
 * The thread form shows a problem beside the setting it names, and too many running, or a lifecycle the thread cannot
 * have, beside Then.
 */
export const THREAD_FORM_PLACES: ProblemPlaces = {
    title: THREAD_FIELDS.title,
    monthly: THREAD_FIELDS.monthly,
    postTime: THREAD_FIELDS.postTime,
    maxComments: THREAD_FIELDS.maxComments,
    ageLimit: THREAD_FIELDS.ageLimit,
    pin: THREAD_FIELDS.pin,
    lifecycle: THREAD_FIELDS.then,
    then: THREAD_FIELDS.then,
};
export const TEXT_FORM_PLACES: ProblemPlaces = {
    body: THREAD_FIELDS.body,
    endNote: THREAD_FIELDS.endNote,
    finalNote: THREAD_FIELDS.finalNote,
};
/** The add form shows too many running beside Start. */
export const ADD_FORM_PLACES: ProblemPlaces = {
    ...THREAD_FORM_PLACES,
    ...TEXT_FORM_PLACES,
    name: THREAD_FIELDS.name,
    then: THREAD_FIELDS.start,
};

/**
 * The thread form's settings and the text form's texts, in each form's order: where each shows another moderator's
 * change, and the order of the fields' fingerprints its identity carries.
 */
export const THREAD_FORM_SETTINGS: readonly (keyof SettingsValues)[] = [
    THREAD_FIELDS.title,
    THREAD_FIELDS.frequency,
    THREAD_FIELDS.monthly,
    THREAD_FIELDS.postTime,
    THREAD_FIELDS.maxComments,
    THREAD_FIELDS.ageLimit,
    THREAD_FIELDS.pin,
    THREAD_FIELDS.lockOnRefresh,
];
export const TEXT_FORM_TEXTS: readonly (keyof TextValues)[] = [
    THREAD_FIELDS.body,
    THREAD_FIELDS.endNote,
    THREAD_FIELDS.finalNote,
];

/** The thread form's settings as a form holds them, so a form shown again carries the moderator's input. */
export interface SettingsValues {
    readonly title: string;
    readonly frequency: string;
    readonly monthly?: string;
    readonly postTime: string;
    /** Undefined when the field was left empty. */
    readonly maxComments: number | undefined;
    /** A one-off thread's age limit, in hours; undefined when the field was left empty. */
    readonly ageLimit: number | undefined;
    readonly pin: string;
    readonly lockOnRefresh: boolean;
}

/** The text form's texts as a form holds them; an empty end note or final note is none. */
export interface TextValues {
    readonly body: string;
    readonly endNote: string;
    readonly finalNote: string;
}

/** The add form's values. */
export type AddValues = SettingsValues & TextValues & Readonly<{ name: string; start: string }>;

/** A slot another thread's pin holds, so the Pin choice can name it. */
export interface SlotHolder {
    readonly lifecycle?: ThreadLifecycle;
    readonly slot: number;
    readonly configName: string;
}

function pinValueOf(config: ThreadConfig): string {
    const pin = getPin(config);
    switch (pin.kind) {
        case "slot":
            return String(pin.slot);
        case "keepSlot":
            return PIN.keep;
        case "none":
            return PIN.none;
    }
}

export function settingsValuesOf(config: ThreadConfig): SettingsValues {
    return {
        title: config.title,
        frequency: config.frequency ?? FREQUENCY_ONLY_CAP,
        ...(config.monthly == null ? {} : { monthly: config.monthly }),
        postTime: config.postTime ?? "",
        maxComments: config.maxComments ?? undefined,
        ageLimit: config.ageLimit ?? undefined,
        pin: pinValueOf(config),
        lockOnRefresh: config.lockOnRefresh === true,
    };
}

export function textValuesOf(config: ThreadConfig): TextValues {
    return { body: config.body, endNote: config.endNote ?? "", finalNote: config.finalNote ?? "" };
}

/** A threads form submission's choice, as submitted, not yet checked. */

export type ThreadsFormEvent = Readonly<{
    open: string | undefined;
    decision?: string | undefined;
    resultId?: string | undefined;
}>;
