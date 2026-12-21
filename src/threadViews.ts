import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts, rotationPorts } from "./composition.js";
import {
    describeListProblem,
    fingerprint,
    getPin,
    lifecycleOf,
    listBackupRevisions,
    listProblems,
} from "./configuration/index.js";
import type { Pin, ThreadConfig } from "./configuration/index.js";
import { layOutDelete } from "./deleteForm.js";
import { layOutImport } from "./importForms.js";
import { layOutEndNow, layOutRotateNow } from "./lifecycleForms.js";
import { alreadyEndedToast } from "./lifecycleText.js";
import type { Moderator } from "./moderators.js";
import { heldUntil, readLivePost } from "./rotation/index.js";
import type { PendingWrite, LivePostView } from "./rotation/index.js";
import { layOutLivePostText, layOutText } from "./textForms.js";
import type { ThreadsContext } from "./threadAccess.js";
import { SOURCE_PASTE, THREAD_FORM_NAMES } from "./threadFields.js";
import type { AddValues, FieldHelp, SettingsValues, SlotHolder, TextValues } from "./threadFields.js";
import { layOutAdd, layOutThread, layOutThreads } from "./threadForms.js";
import { deletedNotice, FORM_UNREADABLE_NOTICE, noLivePostNotice, UNREADABLE_NOTICE } from "./threadText.js";
import type { Then } from "./threadThen.js";
import { readThreadToken } from "./threadTokens.js";
import type { ThreadToken } from "./threadTokens.js";

// Opening each threads form. What a form shows is read fresh, the stored thread configs and the live post, so a form
// shown again after a refusal or a conflict carries the moderator's values over the thread as it stands now, with the
// fingerprint to match.

/**
 * The fingerprints a form opened with. A form shown again before its change reached the change path (a value it does
 * not take, a question to answer, an empty text) keeps them, so its next submission is still checked against what its
 * moderator saw; stamped with the thread as it stands now, it would silently undo a change made in between.
 */
export type Opened = Readonly<{ fingerprint: string; fields?: readonly string[] }>;

/**
 * A form shown again: the moderator's values, the help beside its fields, a notice, and, before its change was checked,
 * the fingerprints it opened with. Without them it carries the thread as it stands now: a fresh form, or one shown
 * again after a conflict its moderator has now seen.
 */
export type Again<Values> = Readonly<{
    values: Values | undefined;
    help: FieldHelp;
    notice: string | undefined;
    opened?: Opened;
}>;

/** A form opened anew. */
export const FRESH: Again<never> = { values: undefined, help: {}, notice: undefined };

/** A form opened anew with a notice: what was just saved, or why this form opened instead. */
export function noticed(notice: string): Again<never> {
    return { values: undefined, help: {}, notice };
}

/** The import form's values: the source chosen and the text pasted. */
export type ImportValues = Readonly<{ source: string; text: string }>;

export type StoredThreads = readonly ThreadConfig[] | "unreadable";

/** The stored thread configs; none when there are none yet, "unreadable" when they cannot be read. */
export async function readThreads(context: ThreadsContext): Promise<StoredThreads> {
    const { list } = await configurationPorts(context).threadConfigStore.read();
    switch (list.kind) {
        case "readable":
            return list.configs;
        case "absent":
            return [];
        case "unreadable":
            return "unreadable";
    }
}

export function findThread(threads: StoredThreads, configName: string): ThreadConfig | undefined {
    return threads === "unreadable"
        ? undefined
        : threads.find((config: ThreadConfig): boolean => config.name === configName);
}

/** The slots threads' pins hold, but for the thread named `except`, whose own form names them. */
function slotHolders(threads: StoredThreads, except: string | undefined): SlotHolder[] {
    return (threads === "unreadable" ? [] : threads).flatMap((config: ThreadConfig): SlotHolder[] => {
        const pin: Pin = getPin(config);
        return pin.kind === "slot" && config.name !== except
            ? [{ slot: pin.slot, configName: config.name, lifecycle: lifecycleOf(config) }]
            : [];
    });
}

/** The threads form: every thread, the list's problems, and `notice` first. */
export async function showThreads(context: ThreadsContext, notice: string | undefined): Promise<UiResponse> {
    const configs = await readThreads(context);
    const problems = configs === "unreadable" ? [] : listProblems(configs).map(describeListProblem);
    const reviews = Object.entries(await rotationPorts(context).journal.all())
        .filter(([, op]: readonly [string, PendingWrite]): boolean => op.result === undefined)
        .map(([name, op]: readonly [string, PendingWrite]): Readonly<{ label: string; value: string }> => ({
            label: `Check Reddit for ${name}`,
            value: `review:${op.attempt}`,
        }));
    return {
        showForm: { name: THREAD_FORM_NAMES.threads, form: layOutThreads({ configs, problems, notice, reviews }) },
    };
}

/** The threads form, saying why a form for `configName` could not open: the list unreadable, or the thread deleted. */
export async function showMissing(
    threads: StoredThreads,
    configName: string,
    context: ThreadsContext,
): Promise<UiResponse> {
    return await showThreads(context, threads === "unreadable" ? UNREADABLE_NOTICE : deletedNotice(configName));
}

/** The thread a form submission names, and the thread as stored now; otherwise the threads form saying why not. */
export type SubmittedThread =
    | Readonly<{ kind: "found"; token: ThreadToken; current: ThreadConfig }>
    | Readonly<{ kind: "missing"; response: UiResponse }>;

/** Reads the thread a form carried, as untrusted input, and finds it in the stored list. */
export async function readSubmittedThread(
    value: string | undefined,
    moderator: Moderator,
    context: ThreadsContext,
): Promise<SubmittedThread> {
    const token = readThreadToken(value);
    if (token === undefined) {
        console.warn(`u/${moderator.username} submitted a threads form that names no thread.`);
        return { kind: "missing", response: await showThreads(context, FORM_UNREADABLE_NOTICE) };
    }

    const threads = await readThreads(context);
    const current = findThread(threads, token.configName);
    return current === undefined
        ? { kind: "missing", response: await showMissing(threads, token.configName, context) }
        : { kind: "found", token, current };
}

async function livePostOf(configName: string, context: ThreadsContext): Promise<LivePostView | undefined> {
    return await readLivePost(configName, rotationPorts(context));
}

/** The thread form shown again: as any form, and with the moderator's Then, kept when the thread still offers it. */
export type ThreadAgain = Again<SettingsValues> & Readonly<{ then?: Then | undefined }>;

/** The thread form for `configName`, as it is stored now. */
export async function showThread(configName: string, again: ThreadAgain, context: ThreadsContext): Promise<UiResponse> {
    const threads = await readThreads(context);
    const config = findThread(threads, configName);
    if (config === undefined) {
        return await showMissing(threads, configName, context);
    }

    const livePost = await livePostOf(configName, context);
    const holders = slotHolders(threads, configName);
    const { opened, ...shownAgain } = again;
    const form = layOutThread({
        config,
        fingerprint: opened?.fingerprint ?? fingerprint(config),
        fields: opened?.fields,
        livePost,
        holders,
        ...shownAgain,
    });
    return { showForm: { name: THREAD_FORM_NAMES.thread, form } };
}

/** The text form for `configName`, with the live post's own text, if any, to keep or replace. */
export async function showText(
    configName: string,
    again: Again<TextValues>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const threads = await readThreads(context);
    const config = findThread(threads, configName);
    if (config === undefined) {
        return await showMissing(threads, configName, context);
    }

    const livePost = await livePostOf(configName, context);
    const { opened, ...shownAgain } = again;
    const form = layOutText({
        config,
        fingerprint: opened?.fingerprint ?? fingerprint(config),
        fields: opened?.fields,
        ownText: livePost?.ownText,
        ...shownAgain,
    });
    return { showForm: { name: THREAD_FORM_NAMES.text, form } };
}

/** The live post text form for `livePost`, showing the moderator's text if given, else the post's. */
export function showLivePostTextOf(configName: string, livePost: LivePostView, again: Again<string>): UiResponse {
    const form = layOutLivePostText({
        configName,
        livePost,
        fingerprint: again.opened?.fingerprint ?? fingerprint(livePost.body),
        text: again.values ?? livePost.body,
        help: again.help,
        notice: again.notice,
    });
    return { showForm: { name: THREAD_FORM_NAMES.livePostText, form } };
}

/** The live post text form for `configName`'s live post now; its thread form when it has none. */
export async function showLivePostText(
    configName: string,
    again: Again<string>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const livePost = await livePostOf(configName, context);
    return livePost === undefined
        ? await showThread(configName, noticed(noLivePostNotice(configName)), context)
        : showLivePostTextOf(configName, livePost, again);
}

/** The delete form for `config`, saying whether the thread form held changes it did not save. */
export async function showDelete(
    config: ThreadConfig,
    unsavedEdits: boolean,
    context: ThreadsContext,
): Promise<UiResponse> {
    const livePost = await livePostOf(config.name, context);
    const form = layOutDelete({ config, fingerprint: fingerprint(config), livePost, unsavedEdits });
    return { showForm: { name: THREAD_FORM_NAMES.delete, form } };
}

/** How the End now form is shown: whether the thread form held unsaved changes, and the moderator's final note. */
export type EndNowAgain = Readonly<{
    unsavedEdits: boolean;
    finalNote: string | undefined;
    help: FieldHelp;
    notice: string | undefined;
    opened?: Opened;
}>;

/** The End now form for `config`, naming its live post, if it has one; a thread already ended is told so instead. */
export async function showEndNow(
    config: ThreadConfig,
    again: EndNowAgain,
    context: ThreadsContext,
): Promise<UiResponse> {
    if (lifecycleOf(config) === "ended") {
        return { showToast: alreadyEndedToast(config.name) };
    }

    const livePost = await livePostOf(config.name, context);
    const { opened, ...shownAgain } = again;
    const form = layOutEndNow({
        config,
        fingerprint: opened?.fingerprint ?? fingerprint(config),
        livePost,
        ...shownAgain,
    });
    return { showForm: { name: THREAD_FORM_NAMES.endNow, form } };
}

/** The Rotate now form for `config`'s live post; its thread form, saying so, when it has none to rotate. */
export async function showRotateNow(
    config: ThreadConfig,
    unsavedEdits: boolean,
    context: ThreadsContext,
): Promise<UiResponse> {
    const livePost = await livePostOf(config.name, context);
    if (livePost === undefined) {
        return await showThread(config.name, noticed(noLivePostNotice(config.name)), context);
    }

    const form = layOutRotateNow({
        hold: await heldUntil(config.name, rotationPorts(context).journal),
        config,
        fingerprint: fingerprint(config),
        livePost,
        unsavedEdits,
    });
    return { showForm: { name: THREAD_FORM_NAMES.rotateNow, form } };
}

/** The add form, naming the slots threads' pins hold; the threads form when the stored list cannot be read. */
export async function showAdd(again: Again<AddValues>, context: ThreadsContext): Promise<UiResponse> {
    const threads = await readThreads(context);
    if (threads === "unreadable") {
        return await showThreads(context, UNREADABLE_NOTICE);
    }

    const form = layOutAdd({ holders: slotHolders(threads, undefined), ...again });
    return { showForm: { name: THREAD_FORM_NAMES.add, form } };
}

/** The import form, offering the backup page's latest revisions. */
export async function showImport(again: Again<ImportValues>, context: ThreadsContext): Promise<UiResponse> {
    const revisions = await listBackupRevisions(configurationPorts(context));
    const values = again.values ?? { source: SOURCE_PASTE, text: "" };
    const form = layOutImport({ revisions, ...values, help: again.help, notice: again.notice });
    return { showForm: { name: THREAD_FORM_NAMES.import, form } };
}
