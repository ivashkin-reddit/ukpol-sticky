import type { Form, UiResponse } from "@devvit/web/shared";

function isUiResponse(body: unknown): body is UiResponse {
    return typeof body === "object" && body !== null && "showForm" in body;
}

/** The form a route's answer shows. */
export function shownForm(body: unknown): Form | undefined {
    const response: UiResponse | undefined = isUiResponse(body) ? body : undefined;
    return response?.showForm?.form;
}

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

/** Submit the defaults the form actually offers, including the client's zero for a blank number. */
export function defaults(fields: readonly FieldView[]): Readonly<Record<string, unknown>> {
    const values: Record<string, unknown> = {};
    for (const field of fields) {
        if (field.name !== undefined) {
            values[field.name] = field.type === "number" ? (field.defaultValue ?? 0) : field.defaultValue;
        }
    }
    return values;
}
