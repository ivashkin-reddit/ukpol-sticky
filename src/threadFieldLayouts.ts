import type { FormField } from "@devvit/web/shared";
import {
    AGE_LIMIT_HOURS,
    MAX_PASTE_LENGTH,
    MAX_SLOT,
    ONE_OFF,
    SCHEDULE_FREQUENCIES,
    THREAD_LIMITS,
} from "./configuration/index.js";
import { OLD_REDDIT_SLOTS } from "./highlights/index.js";
import { FREQUENCY_ONLY_CAP, PIN, THREAD_FIELDS } from "./threadFields.js";
import type { FieldHelp, SettingsValues, SlotHolder, TextValues } from "./threadFields.js";

// The fields the threads forms share: what a form was opened for, a list shown read-only, a thread's settings and
// texts, and a pasted list. Each field shows the help given for it, a problem or another moderator's change, in place
// of its standing help.

type Option = Readonly<{ label: string; value: string }>;

/** A paragraph field's height, in lines, for a body or a pasted list, and for an end note. */
const TALL = 12;
const SHORT = 4;

/** Frequency's standing help. */
export const FREQUENCY_HELP =
    "When the live post rotates by time, at the post time. Every recurring thread also rotates at its comment cap. A one-off thread's live post is never replaced: it ends at its age limit or comment cap.";
// Reddit shows a number field left empty as 0, and submits it so: the help names 0, which moderators see, as none.
/** The comment cap's standing help. */
export const CAP_HELP_ONE_OFF =
    "The live post rotates when it has this many comments. A one-off thread ends at it instead, and may leave it at 0, for none, if it has an age limit.";
/** The age limit's standing help. */
export const AGE_LIMIT_HELP = `One-off threads only: the thread ends this many hours after its live post appears, ${String(AGE_LIMIT_HOURS.min)} to ${String(AGE_LIMIT_HOURS.max)}. Leave it at 0, for none, to end only at the comment cap. Ignored for other frequencies.`;
/** The final note's standing help. */
export const FINAL_NOTE_HELP = `The comment pinned on the live post when the thread ends: by End now, a sunset, or a one-off's limit. Leave it empty for none; ending still unpins and locks the post. Up to ${THREAD_LIMITS.finalNote.toLocaleString("en")} characters.`;

/** The help shown beside a field: what was given for it, else its standing help. */
function helpFor(help: FieldHelp, name: string, standing?: string): string | undefined {
    return help[name] ?? standing;
}

/** Joins a description's sentences, skipping those not given. */
export function describe(sentences: readonly (string | undefined)[]): string {
    return sentences.filter((sentence: string | undefined): sentence is string => sentence !== undefined).join(" ");
}

/** A disabled one-option select: how a form carries what it was opened for, as Devvit forms have no hidden fields. */
export function identityField(name: string, label: string, option: Option): FormField {
    return {
        type: "select",
        name,
        label,
        options: [option],
        defaultValue: [option.value],
        disabled: true,
        required: true,
    };
}

/** A disabled paragraph: how a form shows a list, one line each. */
export function listField(name: string, label: string, text: string): FormField {
    return { type: "paragraph", name, label, defaultValue: text, disabled: true };
}

/** A required select, with the help given for it, else its standing help. */
export function choiceField(
    field: Readonly<{
        name: string;
        label: string;
        options: readonly Option[];
        chosen: string | undefined;
        standing?: string | undefined;
    }>,
    help: FieldHelp,
): FormField {
    return {
        type: "select",
        name: field.name,
        label: field.label,
        options: [...field.options],
        ...(field.chosen === undefined ? {} : { defaultValue: [field.chosen] }),
        required: true,
        helpText: helpFor(help, field.name, field.standing),
    };
}

function capitalised(text: string): string {
    return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

/** Daily, then Mondays to Sundays, as a week reads; the stored order starts on Sunday. */
function frequencyOptions(): Option[] {
    const weekdays = SCHEDULE_FREQUENCIES.filter((frequency: string): boolean => frequency !== "sundays");
    return [...weekdays, "sundays"].map((frequency: string): Option => ({
        label: capitalised(frequency),
        value: frequency,
    }));
}

function slotOption(slot: number, holders: readonly SlotHolder[]): Option {
    const name = slot <= OLD_REDDIT_SLOTS ? `Slot ${String(slot)} (old.reddit sticky)` : `Slot ${String(slot)}`;
    const holder = holders.find((candidate: SlotHolder): boolean => candidate.slot === slot);
    return { label: holder === undefined ? name : `${name}: ${holder.configName}'s`, value: String(slot) };
}

function pinOptions(holders: readonly SlotHolder[]): Option[] {
    const slots = Array.from({ length: MAX_SLOT }, (_unused: unknown, index: number): number => index + 1);
    return [
        { label: "Not pinned", value: PIN.none },
        { label: "Same slot as the last live post", value: PIN.keep },
        ...slots.map((slot: number): Option => slotOption(slot, holders)),
    ];
}

function titleField(title: string, help: FieldHelp): FormField {
    return {
        type: "string",
        name: THREAD_FIELDS.title,
        label: "Title",
        defaultValue: title,
        required: true,
        helpText: helpFor(
            help,
            THREAD_FIELDS.title,
            `Up to ${String(THREAD_LIMITS.title)} characters. {{date …}} becomes the date, e.g. {{date d MMMM yyyy}}.`,
        ),
    };
}

function scheduleFields(values: SettingsValues, help: FieldHelp): FormField[] {
    const frequency = {
        name: THREAD_FIELDS.frequency,
        label: "Frequency",
        options: [
            ...frequencyOptions(),
            { label: "Only at the comment cap", value: FREQUENCY_ONLY_CAP },
            { label: "One-off: never replaced", value: ONE_OFF },
        ],
        chosen: values.frequency,
        standing: FREQUENCY_HELP,
    };
    return [
        choiceField(frequency, help),
        {
            type: "string",
            name: THREAD_FIELDS.postTime,
            label: "Post time (UTC)",
            defaultValue: values.postTime,
            helpText: helpFor(
                help,
                THREAD_FIELDS.postTime,
                "HH:mm, 24-hour. Ignored for Only at the comment cap and One-off.",
            ),
        },
    ];
}

/**
 * The comment cap. Not required by the form, as a one-off thread may leave it at 0, for none; reading the form asks a
 * recurring thread for one.
 */
function capField(maxComments: number | undefined, help: FieldHelp): FormField {
    return {
        type: "number",
        name: THREAD_FIELDS.maxComments,
        label: "Comment cap",
        defaultValue: maxComments,
        helpText: helpFor(help, THREAD_FIELDS.maxComments, CAP_HELP_ONE_OFF),
    };
}

function ageLimitField(ageLimit: number | undefined, help: FieldHelp): FormField {
    return {
        type: "number",
        name: THREAD_FIELDS.ageLimit,
        label: "Age limit (hours)",
        defaultValue: ageLimit,
        helpText: helpFor(help, THREAD_FIELDS.ageLimit, AGE_LIMIT_HELP),
    };
}

/** A thread's settings, in the form's order: title, frequency, post time, comment cap, age limit, pin and lock. */
export function settingsFields(values: SettingsValues, holders: readonly SlotHolder[], help: FieldHelp): FormField[] {
    const pin = { name: THREAD_FIELDS.pin, label: "Pin", options: pinOptions(holders), chosen: values.pin };
    return [
        titleField(values.title, help),
        ...scheduleFields(values, help),
        capField(values.maxComments, help),
        ageLimitField(values.ageLimit, help),
        choiceField(pin, help),
        {
            type: "boolean",
            name: THREAD_FIELDS.lockOnRefresh,
            label: "Lock the old post when it rotates",
            defaultValue: values.lockOnRefresh,
        },
    ];
}

/** The final note, as the text form and the End now form show it. */
export function finalNoteField(finalNote: string, help: FieldHelp): FormField {
    return {
        type: "paragraph",
        name: THREAD_FIELDS.finalNote,
        label: "Final note",
        defaultValue: finalNote,
        lineHeight: SHORT,
        helpText: helpFor(help, THREAD_FIELDS.finalNote, FINAL_NOTE_HELP),
    };
}

/** A thread's texts: the body, required, the end note and the final note. */
export function textFields(values: TextValues, help: FieldHelp): FormField[] {
    return [
        {
            type: "paragraph",
            name: THREAD_FIELDS.body,
            label: "Body",
            defaultValue: values.body,
            lineHeight: TALL,
            required: true,
            helpText: helpFor(help, THREAD_FIELDS.body, `Up to ${THREAD_LIMITS.body.toLocaleString("en")} characters.`),
        },
        {
            type: "paragraph",
            name: THREAD_FIELDS.endNote,
            label: "End note",
            defaultValue: values.endNote,
            lineHeight: SHORT,
            helpText: helpFor(
                help,
                THREAD_FIELDS.endNote,
                `Up to ${THREAD_LIMITS.endNote.toLocaleString("en")} characters, posted on each live post as it rotates. {{new post}} becomes a link to the new live post.`,
            ),
        },
        finalNoteField(values.finalNote, help),
    ];
}

/** A new thread's name, fixed once created. */
export function nameField(name: string, help: FieldHelp): FormField {
    return {
        type: "string",
        name: THREAD_FIELDS.name,
        label: "Name",
        defaultValue: name,
        required: true,
        helpText: helpFor(
            help,
            THREAD_FIELDS.name,
            `Up to ${String(THREAD_LIMITS.name)} characters. Fixed once created.`,
        ),
    };
}

/** One live post's text, saved exactly as written. */
export function livePostTextField(text: string, help: FieldHelp): FormField {
    return {
        type: "paragraph",
        name: THREAD_FIELDS.text,
        label: "Text",
        defaultValue: text,
        lineHeight: TALL,
        required: true,
        helpText: helpFor(
            help,
            THREAD_FIELDS.text,
            `Up to ${THREAD_LIMITS.body.toLocaleString("en")} characters, saved as written: {{date …}} is not filled in.`,
        ),
    };
}

/** A pasted list of thread configs, as the import forms take it. */
export function yamlField(text: string, standing: string, help: FieldHelp): FormField {
    return {
        type: "paragraph",
        name: THREAD_FIELDS.yaml,
        label: "Thread configs (YAML)",
        defaultValue: text,
        lineHeight: TALL,
        helpText: helpFor(
            help,
            THREAD_FIELDS.yaml,
            `${standing} Up to ${MAX_PASTE_LENGTH.toLocaleString("en")} characters.`,
        ),
    };
}
