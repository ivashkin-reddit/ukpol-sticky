import type { Form, FormField } from "@devvit/web/shared";
import { THREAD_INTENTS, offeredIntents } from "../../../configuration/views.js";
import type { ThreadConfig, ThreadIntent } from "../../../configuration/views.js";
import type { LivePostView } from "../../../rotation/views.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { describeRunning } from "../../shared/runningCounts.js";
import { choiceField, describe, identityField } from "../../shared/selectFields.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { shownText } from "../../shared/shownText.js";
import { nameField, settingsFields, textFields } from "../fields/threadFieldLayouts.js";
import { FREQUENCY_ONLY_CAP, OPEN, PIN, settingsValuesOf, START, THREAD_FIELDS } from "../fields/threadFields.js";
import type { AddValues, SettingsValues, SlotHolder } from "../fields/threadFields.js";
import { settingsFieldFingerprints } from "../fields/threadMerge.js";
import {
    describeLivePost,
    describeThreadLine,
    NO_THREADS,
    TEXT_FORM_CHOICE,
    UNREADABLE_NOTICE,
} from "../fields/threadText.js";
import { threadToken } from "../fields/threadTokens.js";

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
    start: START.paused,
};

/** What the add form is for: its description's first sentence. */
const ADD_PURPOSE = "A new managed thread: its settings, its text, and whether it starts now.";

/** What the thread form is for: its description's first sentence. */
function threadPurpose(configName: string): string {
    return `Change ${configName}'s settings, then choose what Continue does.`;
}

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
    readonly reviews?: readonly Option[];
    /** The stored thread configs; "unreadable" when they cannot be read, so the form offers only Import. */
    readonly configs: readonly ThreadConfig[] | "unreadable";
    /** What the list's problems are, worded, such as too many running. */
    readonly problems: readonly string[];
    readonly notice: string | undefined;
}

/** What the threads form is for, when the list can be read; when it cannot, the notice saying so says what to do. */
const THREADS_PURPOSE = "Choose a thread to change it, or Add a thread, Import thread configs or Help.";

function openOptions(configs: readonly ThreadConfig[] | "unreadable"): Option[] {
    const importOption = { label: "Import thread configs", value: OPEN.import };
    const helpOption = { label: "Help", value: OPEN.help };
    return configs === "unreadable"
        ? [importOption, helpOption]
        : [
              ...configs.map((config: ThreadConfig): Option => ({
                  label: config.name,
                  value: `${OPEN.thread}${config.name}`,
              })),
              { label: configs.length === 0 ? "Create a draft" : "Add a thread", value: OPEN.add },
              { label: configs.length === 0 ? "Choose a template" : "Template or duplicate", value: "action:drafts" },
              ...(configs.some((config: ThreadConfig): boolean => config.enabled)
                  ? [{ label: "Pause all running threads", value: "action:pauseAll" }]
                  : []),
              configs.length === 0 ? { label: "Review a backup", value: OPEN.import } : importOption,
              helpOption,
          ];
}

function listPurpose(configs: readonly ThreadConfig[]): string {
    return configs.length === 0
        ? "Create a paused draft, choose a template or review a backup. Nothing posts until you confirm a start."
        : THREADS_PURPOSE;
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
    const open = {
        name: THREAD_FIELDS.open,
        label: "Open",
        options: [...(view.reviews ?? []), ...openOptions(view.configs)],
        chosen: undefined,
        standing: THREAD_PROMPTS.open,
    };
    return {
        title: "Sticky Manager threads",
        description: describe([
            view.configs === "unreadable" ? undefined : listPurpose(readable),
            view.notice,
            describeList(view.configs),
            ...view.problems,
        ]),
        fields: [
            ...(readable.length === 0
                ? []
                : [shownText(THREAD_FIELDS.threads, "Threads", readable.map(describeThreadLine).join("\n"))]),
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
    /** The fields' fingerprints the form carries: as it opened, when shown again before its change was checked. */
    readonly fields?: readonly string[] | undefined;
    readonly livePost: LivePostView | undefined;
    /** The slots other threads' pins hold. */
    readonly holders: readonly SlotHolder[];
    /** The moderator's values, when the form is shown again; undefined shows the stored ones. */
    readonly values: SettingsValues | undefined;
    /** The moderator's Then, when the form is shown again: chosen again while the thread offers it. */
    readonly then?: ThreadIntent | undefined;
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** Each Then choice's label. */
const THEN_LABELS: Readonly<Record<ThreadIntent, string>> = {
    [THREAD_INTENTS.save]: "Save",
    [THREAD_INTENTS.preview]: "Preview changes without saving",
    [THREAD_INTENTS.saveThenText]: TEXT_FORM_CHOICE,
    [THREAD_INTENTS.saveThenLivePostText]: "Save, then open this live post's text form",
    [THREAD_INTENTS.saveAndPause]: "Save and pause",
    [THREAD_INTENTS.saveAndResume]: "Save and resume",
    [THREAD_INTENTS.saveAndSunset]: "Save and sunset",
    [THREAD_INTENTS.saveAndCancelSunset]: "Save and cancel the sunset",
    [THREAD_INTENTS.saveAndStartAgain]: "Save and start again",
    [THREAD_INTENTS.rotateNow]: "Rotate now… (asks first)",
    [THREAD_INTENTS.endNow]: "End now… (asks first)",
    [THREAD_INTENTS.delete]: "Delete… (asks first)",
};

/** The thread form: the thread, its settings, and what to do after saving them. */
export function layOutThread(view: ThreadView): Form {
    const { config } = view;
    const choices = offeredIntents(config, view.livePost !== undefined);
    const then = {
        name: THREAD_FIELDS.then,
        label: "Then",
        options: choices.map((value: ThreadIntent): Option => ({ label: THEN_LABELS[value], value })),
        chosen: view.then !== undefined && choices.includes(view.then) ? view.then : THREAD_INTENTS.save,
        standing: THREAD_PROMPTS.then,
    };
    return {
        title: config.name,
        description: describe([threadPurpose(config.name), view.notice, describeLivePost(view.livePost, config)]),
        fields: [
            threadField(config.name, view.fingerprint, view.fields ?? settingsFieldFingerprints(config)),
            ...settingsFields(view.values ?? settingsValuesOf(config), view.holders, view.help),
            choiceField(then, view.help),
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
        standing: THREAD_PROMPTS.start,
    };
    return {
        title: "Add a thread",
        description: describe([ADD_PURPOSE, view.notice]),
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
