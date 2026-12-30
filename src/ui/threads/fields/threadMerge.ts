import { fingerprint } from "../../../configuration/views.js";
import type { ThreadConfig } from "../../../configuration/views.js";
import { settingsValuesOf, TEXT_FORM_TEXTS, textValuesOf, THREAD_FORM_SETTINGS } from "./threadFields.js";
import type { ThreadToken } from "./threadTokens.js";

/** Only advance an edit's version when the moderator is shown a conflict with that version. */
export function redisplayToken(
    opened: ThreadToken,
    compared: ThreadConfig | undefined,
    fieldsOf: (config: ThreadConfig) => readonly string[],
): ThreadToken {
    return compared === undefined
        ? opened
        : { configName: compared.name, fingerprint: fingerprint(compared), fields: fieldsOf(compared) };
}

// A thread form shown again after a conflict is merged: each field the moderator left as opened takes the thread's
// value now, and each field they changed keeps theirs, so a second save never puts back what another moderator just
// changed. To tell the two apart, the form's identity carries a short fingerprint of each field's value as it opened.

const FIELD_FINGERPRINT_LENGTH = 8;

/** A field's fingerprint as a threads form carries it: the first 8 hex characters of its value's fingerprint. */
export function fieldFingerprint(value: unknown): string {
    return fingerprint(value).slice(0, FIELD_FINGERPRINT_LENGTH);
}

/** The fingerprints of `fields` of `values`, in that order. */
export function fieldFingerprints<Values extends object>(values: Values, fields: readonly (keyof Values)[]): string[] {
    return fields.map((field: keyof Values): string => fieldFingerprint(values[field]));
}

/** The fingerprints the thread form carries: each setting it shows of `config`, in the form's order. */
export function settingsFieldFingerprints(config: ThreadConfig): string[] {
    return fieldFingerprints(settingsValuesOf(config), THREAD_FORM_SETTINGS);
}

/** The fingerprints the text form carries: `config`'s body, then its end note. */
export function textFieldFingerprints(config: ThreadConfig): string[] {
    return fieldFingerprints(textValuesOf(config), TEXT_FORM_TEXTS);
}

/** A form's values merged over the thread's values now, and the fields both moderators changed. */
export interface Merged<Values> {
    readonly values: Values;
    readonly clashing: readonly (keyof Values)[];
}

/** What a merge takes: the moderator's values, the thread's values now, and the fields' fingerprints as opened. */
export interface MergeInput<Values> {
    readonly submitted: Values;
    readonly current: Values;
    /** One fingerprint per field in `fields`, as the form opened. */
    readonly opened: readonly string[];
    readonly fields: readonly (keyof Values)[];
}

/**
 * The moderator's values merged over the thread's values now: a field whose submitted value still has the fingerprint
 * it opened with takes its value now; a field the moderator changed keeps theirs, and is named in `clashing` when the
 * thread's value changed since too. Undefined when `opened` does not hold one fingerprint per field.
 */
export function mergeOver<Values extends object>(input: MergeInput<Values>): Merged<Values> | undefined {
    const { submitted, current, opened, fields } = input;
    if (opened.length !== fields.length) {
        return undefined;
    }

    const changedSince = (held: Values): readonly (keyof Values)[] =>
        fields.filter((field: keyof Values, index: number): boolean => fieldFingerprint(held[field]) !== opened[index]);
    const theirs = changedSince(current);
    const mine = changedSince(submitted);
    const merged = { ...current };
    for (const field of mine) {
        merged[field] = submitted[field];
    }

    return { values: merged, clashing: mine.filter((field: keyof Values): boolean => theirs.includes(field)) };
}
