import type { Form, FormField } from "@devvit/web/shared";
import { getPin, isOneOff } from "./configuration/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import type { LivePostView } from "./rotation/index.js";
import { cut, describeRunning } from "./statusText.js";
import {
    choiceField,
    describe,
    identityField,
    listField,
    nameField,
    settingsFields,
    textFields,
} from "./threadFieldLayouts.js";
import {
    CONFIRM,
    FREQUENCY_ONLY_CAP,
    OPEN,
    PIN,
    settingsValuesOf,
    START,
    THEN,
    THREAD_FIELDS,
} from "./threadFields.js";
import type { AddValues, FieldHelp, SettingsValues, SlotHolder } from "./threadFields.js";
import { settingsFieldFingerprints } from "./threadMerge.js";
import { describeLivePost, describeThreadLine, NO_THREADS, UNREADABLE_NOTICE } from "./threadText.js";
import { threadToken } from "./threadTokens.js";

// The threads forms that manage threads: the list, a thread's settings, deleting it, and adding one. A form that edits
// a thread carries the thread and its fingerprint as opened.

type Option = Readonly<{ label: string; value: string }>;

/** A new thread's values, before the moderator fills any in. */
const NEW_THREAD: AddValues = {
    name: "",
    title: "",
    frequency: FREQUENCY_ONLY_CAP,
    postTime: "",
    maxComments: undefined,
    ageLimit: undefined,
    pin: PIN.none,
    lockOnRefresh: false,
    body: "",
    endNote: "",
    finalNote: "",
    start: START.running,
};

/**
 * The thread a form edits, carried as its name, its fingerprint as opened, and the fingerprints of the fields the form
 * shows, which a form shown again after a conflict merges by.
 */
export function threadField(configName: string, fingerprint: string, fields: readonly string[] = []): FormField {
    return identityField(THREAD_FIELDS.thread, "Thread", {
        label: configName,
        value: threadToken(fingerprint, configName, fields),
    });
}

/** What the threads form shows. */
export interface ThreadsView {
    /** The stored thread configs; "unreadable" when they cannot be read, so the form offers only Import. */
    readonly configs: readonly ThreadConfig[] | "unreadable";
    /** What the list's problems are, worded, such as too many running. */
    readonly problems: readonly string[];
    readonly notice: string | undefined;
}

function openOptions(configs: readonly ThreadConfig[] | "unreadable"): Option[] {
    const importOption = { label: "Import thread configs", value: OPEN.import };
    return configs === "unreadable"
        ? [importOption]
        : [
              ...configs.map((config: ThreadConfig): Option => ({
                  label: config.name,
                  value: `${OPEN.thread}${config.name}`,
              })),
              { label: "Add a thread", value: OPEN.add },
              importOption,
          ];
}

function describeList(configs: readonly ThreadConfig[] | "unreadable"): string {
    if (configs === "unreadable") {
        return UNREADABLE_NOTICE;
    }

    return configs.length === 0 ? `${describeRunning(configs)} ${NO_THREADS}` : describeRunning(configs);
}

/** The threads form: how many run, each thread's line, and a choice of thread, Add or Import. */
export function layOutThreads(view: ThreadsView): Form {
    const readable = view.configs === "unreadable" ? [] : view.configs;
    const open = { name: THREAD_FIELDS.open, label: "Open", options: openOptions(view.configs), chosen: undefined };
    return {
        title: "Sticky Manager threads",
        description: describe([view.notice, describeList(view.configs), ...view.problems]),
        fields: [
            ...(readable.length === 0
                ? []
                : [listField(THREAD_FIELDS.threads, "Threads", cut(readable.map(describeThreadLine).join("\n")))]),
            choiceField(open, {}),
        ],
        acceptLabel: "Open",
        cancelLabel: "Close",
    };
}

/** What the thread form shows. */
export interface ThreadView {
    readonly config: ThreadConfig;
    readonly fingerprint: string;
    readonly livePost: LivePostView | undefined;
    /** The slots other threads' pins hold. */
    readonly holders: readonly SlotHolder[];
    /** The moderator's values, when the form is shown again; undefined shows the stored ones. */
    readonly values: SettingsValues | undefined;
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** Then's standing help. */
export const THEN_HELP =
    "Choices that ask first open a form to confirm and save nothing here. Every other choice saves your changes first; the text choices then open the next form.";

/** Set a sunset, or cancel the one the thread has. */
function sunsetOption(config: ThreadConfig): Option {
    return config.sunset === true
        ? { label: "Save and cancel the sunset", value: THEN.saveAndCancelSunset }
        : { label: "Save and sunset", value: THEN.saveAndSunset };
}

/** The lifecycle choices a running or paused thread offers: pause or resume, a sunset, Rotate now and End now. */
function lifecycleOptions(view: ThreadView): Option[] {
    const { config } = view;
    const recurring = !isOneOff(config);
    return [
        config.enabled
            ? { label: "Save and pause", value: THEN.saveAndPause }
            : { label: "Save and resume", value: THEN.saveAndResume },
        ...(recurring ? [sunsetOption(config)] : []),
        ...(config.enabled && recurring && view.livePost !== undefined
            ? [{ label: "Rotate now… (asks first)", value: THEN.rotateNow }]
            : []),
        { label: "End now… (asks first)", value: THEN.endNow },
    ];
}

/** Then's choices by the thread's state: an ended thread can only be saved, started again or deleted. */
function thenOptions(view: ThreadView): Option[] {
    if (view.config.ended === true) {
        return [
            { label: "Save", value: THEN.save },
            { label: "Save, then edit the text", value: THEN.saveThenText },
            { label: "Save and start again", value: THEN.saveAndStartAgain },
            { label: "Delete…", value: THEN.delete },
        ];
    }

    return [
        { label: "Save", value: THEN.save },
        { label: "Save, then edit the text", value: THEN.saveThenText },
        ...(view.livePost === undefined
            ? []
            : [{ label: "Save, then edit this live post's text", value: THEN.saveThenLivePostText }]),
        ...lifecycleOptions(view),
        { label: "Delete…", value: THEN.delete },
    ];
}

/** The thread form: the thread, its settings, and what to do after saving them. */
export function layOutThread(view: ThreadView): Form {
    const { config } = view;
    const then = {
        name: THREAD_FIELDS.then,
        label: "Then",
        options: thenOptions(view),
        chosen: THEN.save,
        standing: THEN_HELP,
    };
    return {
        title: config.name,
        description: describe([view.notice, describeLivePost(view.livePost, config)]),
        fields: [
            threadField(config.name, view.fingerprint, settingsFieldFingerprints(config)),
            ...settingsFields(view.values ?? settingsValuesOf(config), view.holders, view.help),
            choiceField(then, view.help),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}

/** What the delete form shows. */
export interface DeleteView {
    readonly config: ThreadConfig;
    readonly fingerprint: string;
    readonly livePost: LivePostView | undefined;
    /** Whether the thread form held changes it did not save. */
    readonly unsavedEdits: boolean;
}

function describeKeptPost(view: DeleteView): string {
    if (view.livePost === undefined) {
        return "It has no live post.";
    }

    return getPin(view.config).kind === "none"
        ? `Its live post "${view.livePost.title}" stays as it is, open.`
        : `Its live post "${view.livePost.title}" stays as it is, pinned and open, and its slot is free for Pin to slot.`;
}

/** The delete form: what deleting forgets and keeps, and a required choice to delete or keep the thread. */
export function layOutDelete(view: DeleteView): Form {
    const { name } = view.config;
    const options: Option[] = [
        { label: `Delete ${name}: its live post stays pinned and open`, value: CONFIRM.delete },
        { label: `Keep ${name}`, value: CONFIRM.keep },
    ];
    return {
        title: `Delete ${name}?`,
        description: describe([
            `Deleting is final. Sticky Manager forgets ${name}.`,
            describeKeptPost(view),
            "A thread added later under the same name starts with a new post.",
            view.unsavedEdits ? "Your changes in the thread form were not saved." : undefined,
        ]),
        fields: [
            threadField(name, view.fingerprint),
            choiceField({ name: THREAD_FIELDS.confirm, label: "Choice", options, chosen: undefined }, {}),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}

/** What the add form shows. */
export interface AddView {
    /** The moderator's values, when the form is shown again; undefined for a new form. */
    readonly values: AddValues | undefined;
    readonly holders: readonly SlotHolder[];
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** The add form: a new thread's name, settings and texts, and whether it starts running. */
export function layOutAdd(view: AddView): Form {
    const values = view.values ?? NEW_THREAD;
    const start = {
        name: THREAD_FIELDS.start,
        label: "Start",
        options: [
            { label: "Running now: its first live post appears in a few seconds", value: START.running },
            { label: "Paused", value: START.paused },
        ],
        chosen: values.start,
    };
    return {
        title: "Add a thread",
        description: describe([view.notice, "A new managed thread."]),
        fields: [
            nameField(values.name, view.help),
            ...settingsFields(values, view.holders, view.help),
            ...textFields(values, view.help),
            choiceField(start, view.help),
        ],
        acceptLabel: "Add",
        cancelLabel: "Cancel",
    };
}
