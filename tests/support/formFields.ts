/** A form field as far as the layout tests read it. Every Devvit form field is one. */
export type FieldView = Readonly<{
    type: string;
    name?: string;
    label: string;
    defaultValue?: unknown;
    helpText?: string | undefined;
    disabled?: boolean | undefined;
    lineHeight?: number | undefined;
    required?: boolean | undefined;
    options?: readonly Readonly<{ label: string; value: string }>[];
}>;

/** The field named `name`; undefined when the form has none. */
export function fieldNamed(fields: readonly FieldView[], name: string): FieldView | undefined {
    return fields.find((field: FieldView): boolean => field.name === name);
}

/** Each field's name, in the form's order. */
export function fieldNames(fields: readonly FieldView[]): readonly (string | undefined)[] {
    return fields.map((field: FieldView): string | undefined => field.name);
}

/** The values the select named `name` offers, in order; none when the form has no such select. */
export function optionValues(fields: readonly FieldView[], name: string): readonly string[] {
    return (fieldNamed(fields, name)?.options ?? []).map(({ value }): string => value);
}

/** The labels the select named `name` offers, in order; none when the form has no such select. */
export function optionLabels(fields: readonly FieldView[], name: string): readonly string[] {
    return (fieldNamed(fields, name)?.options ?? []).map(({ label }): string => label);
}
