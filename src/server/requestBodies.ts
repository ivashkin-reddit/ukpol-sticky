import type { AddFormEvent } from "../addThread.js";
import type { DeleteFormEvent } from "../deleteThread.js";
import type { LivePostTextFormEvent } from "../editLivePostText.js";
import type { TextFormEvent } from "../editTexts.js";
import type { ThreadFormEvent } from "../editThread.js";
import type { EndNowFormEvent } from "../endNow.js";
import type { HelpFormEvent } from "../help.js";
import { HELP_FIELDS } from "../helpForm.js";
import type { ImportFormEvent, ImportSummaryFormEvent } from "../importThreads.js";
import { PIN_FIELDS } from "../pinForm.js";
import type { PinFormEvent, PinMenuEvent } from "../pinToSlot.js";
import type { RotateNowFormEvent } from "../rotateNow.js";
import type { StatusFormEvent } from "../status.js";
import { STATUS_FORM_CHOICE } from "../statusForm.js";
import { THREAD_FIELDS } from "../threadFields.js";
import type { SettingsEvent } from "../threadSettings.js";
import type { ThreadsFormEvent } from "../threads.js";
import type { CommentCreateEvent, PostDeleteEvent, RefreshJobEvent } from "../triggers.js";

// Devvit Web delivers each trigger and task as a JSON body, which the server treats as untrusted input: each route
// narrows its body to the handler's event, keeping a field only when it has the expected type. A missing or mistyped
// field reads as absent, and the handler's own checks decide what an event without it means.

/** A JSON object: the shape of every Devvit trigger and task body. */
export type JsonObject = Readonly<Record<string, unknown>>;

export function isJsonObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(object: JsonObject, key: string): string | undefined {
    const value = object[key];
    return typeof value === "string" ? value : undefined;
}

function numberField(object: JsonObject, key: string): number | undefined {
    const value = object[key];
    return typeof value === "number" ? value : undefined;
}

function booleanField(object: JsonObject, key: string): boolean | undefined {
    const value = object[key];
    return typeof value === "boolean" ? value : undefined;
}

function objectField(object: JsonObject, key: string): JsonObject | undefined {
    const value = object[key];
    return isJsonObject(value) ? value : undefined;
}

/** The user an event names under `key`, such as an author, if it names one. */
function userField(object: JsonObject, key: string): Readonly<{ name: string }> | undefined {
    const user = objectField(object, key);
    if (user === undefined) {
        return undefined;
    }

    const name = stringField(user, "name");
    return name === undefined ? undefined : { name };
}

function postField(object: JsonObject): CommentCreateEvent["post"] {
    const post = objectField(object, "post");
    if (post === undefined) {
        return undefined;
    }

    const id = stringField(post, "id");
    return id === undefined ? undefined : { id, numComments: numberField(post, "numComments") };
}

export function readCommentCreateEvent(body: JsonObject): CommentCreateEvent {
    return { author: userField(body, "author"), post: postField(body) };
}

export function readPostDeleteEvent(body: JsonObject): PostDeleteEvent {
    return { postId: stringField(body, "postId") };
}

/**
 * A refresh job's thread config, from its task request's data. A job scheduled before refreshes were per thread
 * config has no data; any `configName` that is not a string reads as absent. A thread config may be named "".
 */
export function readRefreshJobEvent(body: JsonObject): RefreshJobEvent {
    const data = objectField(body, "data");
    return { configName: data === undefined ? undefined : stringField(data, "configName") };
}

/** Whether `value` is a list, of values not yet narrowed. */
function isList(value: unknown): value is readonly unknown[] {
    return Array.isArray(value);
}

/** The one string a select's value holds, or undefined: a select submits its choice as a list. */
function onlyString(value: unknown): string | undefined {
    if (!isList(value) || value.length !== 1) {
        return undefined;
    }

    const [first] = value;
    return typeof first === "string" ? first : undefined;
}

/**
 * The thread config a status form submission chose. Only the select is read: the other fields are read-only, but a
 * submission can carry any values. Exactly one string is a choice; anything else is none.
 */
export function readStatusFormEvent(body: JsonObject): StatusFormEvent {
    return { configName: onlyString(body[STATUS_FORM_CHOICE]) };
}

/** The topic a help form submission chose: exactly one string, or none. The read-only topic text is not read. */
export function readHelpFormEvent(body: JsonObject): HelpFormEvent {
    return { topic: onlyString(body[HELP_FIELDS.topic]) };
}

const POST_ID_PREFIX = "t3_";

/** The post a post menu item was pressed on: its target, when that is a post's ID (t3_); anything else is none. */
export function readPinMenuEvent(body: JsonObject): PinMenuEvent {
    const targetId = stringField(body, "targetId");
    return { postId: targetId?.startsWith(POST_ID_PREFIX) === true ? targetId : undefined };
}

/**
 * A pin form submission's choices: the post, the slot, the label and the confirmation, each a select read as exactly
 * one string or as none. The read-only list of highlights, and anything else a submission carries, is not read.
 */
export function readPinFormEvent(body: JsonObject): PinFormEvent {
    return {
        postId: onlyString(body[PIN_FIELDS.post]),
        slot: onlyString(body[PIN_FIELDS.slot]),
        label: onlyString(body[PIN_FIELDS.label]),
        confirmUnpin: onlyString(body[PIN_FIELDS.confirm]),
    };
}

// The threads forms. Each reader keeps a field only with the type its form submits: a select as exactly one string,
// a string or paragraph field as a string, the comment cap and age limit as numbers and the lock as a boolean. A
// read-only list a form shows, and anything else a submission carries, is not read.

export function readThreadsFormEvent(body: JsonObject): ThreadsFormEvent {
    const open = onlyString(body[THREAD_FIELDS.open]);
    return open?.startsWith("resolve:") === true || open?.startsWith("pause:") === true
        ? { open, decision: onlyString(body["decision"]), resultId: stringField(body, "resultId") }
        : { open };
}

/**
 * A number field's entry, or undefined when it was left empty: Reddit's client submits an empty number field as 0,
 * which neither the comment cap nor the age limit takes, so 0 reads as left empty.
 */
function enteredNumber(body: JsonObject, key: string): number | undefined {
    const value = numberField(body, key);
    return value === 0 ? undefined : value;
}

/** The settings the thread and add forms submit. */
function readSettingsEvent(body: JsonObject): SettingsEvent {
    return {
        ...(body["review"] === undefined ? {} : { review: onlyString(body["review"]) }),
        title: stringField(body, THREAD_FIELDS.title),
        frequency: onlyString(body[THREAD_FIELDS.frequency]),
        ...(body[THREAD_FIELDS.monthly] === undefined ? {} : { monthly: stringField(body, THREAD_FIELDS.monthly) }),
        postTime: stringField(body, THREAD_FIELDS.postTime),
        maxComments: enteredNumber(body, THREAD_FIELDS.maxComments),
        ageLimit: enteredNumber(body, THREAD_FIELDS.ageLimit),
        pin: onlyString(body[THREAD_FIELDS.pin]),
        lockOnRefresh: booleanField(body, THREAD_FIELDS.lockOnRefresh),
    };
}

export function readThreadFormEvent(body: JsonObject): ThreadFormEvent {
    return {
        thread: onlyString(body[THREAD_FIELDS.thread]),
        ...readSettingsEvent(body),
        then: onlyString(body[THREAD_FIELDS.then]),
    };
}

export function readTextFormEvent(body: JsonObject): TextFormEvent {
    return {
        thread: onlyString(body[THREAD_FIELDS.thread]),
        body: stringField(body, THREAD_FIELDS.body),
        endNote: stringField(body, THREAD_FIELDS.endNote),
        finalNote: stringField(body, THREAD_FIELDS.finalNote),
        ownText: onlyString(body[THREAD_FIELDS.ownText]),
    };
}

export function readLivePostTextFormEvent(body: JsonObject): LivePostTextFormEvent {
    return { livePost: onlyString(body[THREAD_FIELDS.livePost]), text: stringField(body, THREAD_FIELDS.text) };
}

export function readEndNowFormEvent(body: JsonObject): EndNowFormEvent {
    return {
        thread: onlyString(body[THREAD_FIELDS.thread]),
        finalNote: stringField(body, THREAD_FIELDS.finalNote),
        confirm: onlyString(body[THREAD_FIELDS.confirm]),
    };
}

export function readRotateNowFormEvent(body: JsonObject): RotateNowFormEvent {
    return { livePost: onlyString(body[THREAD_FIELDS.livePost]), confirm: onlyString(body[THREAD_FIELDS.confirm]) };
}

export function readDeleteFormEvent(body: JsonObject): DeleteFormEvent {
    return { thread: onlyString(body[THREAD_FIELDS.thread]), confirm: onlyString(body[THREAD_FIELDS.confirm]) };
}

export function readAddFormEvent(body: JsonObject): AddFormEvent {
    return {
        name: stringField(body, THREAD_FIELDS.name),
        ...readSettingsEvent(body),
        body: stringField(body, THREAD_FIELDS.body),
        endNote: stringField(body, THREAD_FIELDS.endNote),
        finalNote: stringField(body, THREAD_FIELDS.finalNote),
        start: onlyString(body[THREAD_FIELDS.start]),
    };
}

export function readImportFormEvent(body: JsonObject): ImportFormEvent {
    return { source: onlyString(body[THREAD_FIELDS.source]), yaml: stringField(body, THREAD_FIELDS.yaml) };
}

export function readImportSummaryFormEvent(body: JsonObject): ImportSummaryFormEvent {
    return {
        summaryOf: onlyString(body[THREAD_FIELDS.summaryOf]),
        yaml: stringField(body, THREAD_FIELDS.yaml),
        next: onlyString(body[THREAD_FIELDS.next]),
    };
}
