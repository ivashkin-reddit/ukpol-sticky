import type { FormField } from "@devvit/web/shared";
import {
    MAX_PASTE_LENGTH,
    MAX_SLOT,
    ONE_OFF,
    renderTitle,
    SCHEDULE_FREQUENCIES,
    THREAD_LIMITS,
} from "./configuration/index.js";
import { THREAD_PROMPTS } from "./fieldPrompts.js";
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
    const weekdays = SCHEDULE_FREQUENCIES.filter(
        (frequency: string): boolean => frequency !== "sundays" && frequency !== "monthly",
    );
    return [...weekdays, "sundays", "monthly"].map((frequency: string): Option => ({
        label: capitalised(frequency),
        value: frequency,
    }));
}

function slotOption(slot: number, holders: readonly SlotHolder[]): Option {
    const name = slot <= OLD_REDDIT_SLOTS ? `Slot ${String(slot)} (old.reddit sticky)` : `Slot ${String(slot)}`;
    const holder = holders.find((candidate: SlotHolder): boolean => candidate.slot === slot);
    if (holder?.lifecycle === "ended" || holder?.lifecycle === "paused") {
        return { label: `${name}: ${holder.configName} (${holder.lifecycle}, reserved)`, value: String(slot) };
    }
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

function titleHelp(title: string): string {
    if (title.trim() === "") {
        return THREAD_PROMPTS.title;
    }
    try {
        const rendered = renderTitle(title, new Date());
        const remaining = THREAD_LIMITS.title - rendered.length;
        const budget = remaining < 0 ? `${String(-remaining)} over the limit` : `${String(remaining)} characters left`;
        return `${THREAD_PROMPTS.title} Today: ${rendered} (${budget}).`;
    } catch (error: unknown) {
        if (error instanceof RangeError) {
            return THREAD_PROMPTS.title;
        }
        throw error;
    }
}

function titleField(title: string, help: FieldHelp): FormField {
    return {
        type: "string",
        name: THREAD_FIELDS.title,
        label: "Title",
        defaultValue: title,
        required: true,
        helpText: helpFor(help, THREAD_FIELDS.title, titleHelp(title)),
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
        standing: THREAD_PROMPTS.frequency,
    };
    return [
        choiceField(frequency, help),
        {
            type: "string",
            name: THREAD_FIELDS.monthly,
            label: "Monthly rule (monthly only)",
            defaultValue: values.monthly ?? "",
            helpText: helpFor(
                help,
                THREAD_FIELDS.monthly,
                "1–31, last, or first, second, third, fourth or last with a weekday, e.g. first-monday. Short months use their last day.",
            ),
        },
        {
            type: "string",
            name: THREAD_FIELDS.postTime,
            label: "Post time (UTC)",
            defaultValue: values.postTime,
            helpText: helpFor(help, THREAD_FIELDS.postTime, THREAD_PROMPTS.postTime),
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
        helpText: helpFor(help, THREAD_FIELDS.maxComments, THREAD_PROMPTS.maxComments),
    };
}

function ageLimitField(ageLimit: number | undefined, help: FieldHelp): FormField {
    return {
        type: "number",
        name: THREAD_FIELDS.ageLimit,
        label: "Age limit (hours)",
        defaultValue: ageLimit,
        helpText: helpFor(help, THREAD_FIELDS.ageLimit, THREAD_PROMPTS.ageLimit),
    };
}

/** A thread's settings, in the form's order: title, frequency, post time, comment cap, age limit, pin and lock. */
export function settingsFields(values: SettingsValues, holders: readonly SlotHolder[], help: FieldHelp): FormField[] {
    const pin = {
        name: THREAD_FIELDS.pin,
        label: "Pin",
        options: pinOptions(holders),
        chosen: values.pin,
        standing: THREAD_PROMPTS.pin,
    };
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
            helpText: helpFor(help, THREAD_FIELDS.lockOnRefresh, THREAD_PROMPTS.lockOnRefresh),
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
        helpText: helpFor(help, THREAD_FIELDS.finalNote, THREAD_PROMPTS.finalNote),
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
            helpText: helpFor(help, THREAD_FIELDS.body, THREAD_PROMPTS.body),
        },
        {
            type: "paragraph",
            name: THREAD_FIELDS.endNote,
            label: "End note",
            defaultValue: values.endNote,
            lineHeight: SHORT,
            helpText: helpFor(help, THREAD_FIELDS.endNote, THREAD_PROMPTS.endNote),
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
        helpText: helpFor(help, THREAD_FIELDS.name, THREAD_PROMPTS.name),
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
        helpText: helpFor(help, THREAD_FIELDS.text, THREAD_PROMPTS.text),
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
