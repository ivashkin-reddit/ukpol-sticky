import type { FormField } from "@devvit/web/shared";
/** Help text shown beside a field, by the field's name: a problem, or another moderator's change. */
export type FieldHelp = Readonly<Partial<Record<string, string>>>;

export type Option = Readonly<{ label: string; value: string }>;

/** The help shown beside a field: what was given for it, else its standing help. */
export function helpFor(help: FieldHelp, name: string, standing?: string): string | undefined {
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
