import type { Form, FormField, FormFieldGroup, ParagraphField } from "@devvit/web/shared";

// Read-only text, as every form shows it. A form never builds a disabled text field itself (eslint/architecture.mjs
// refuses one): it declares each read-only text here, and the UI route edge lays it out for the client that asked
// (src/server/clientLayout.ts).

/**
 * Read-only text: a disabled paragraph as many lines tall as `text` has, so the web shows it whole, scrolling only where
 * a line wraps. The Reddit apps get it in the form's description instead (`forApps`).
 */
export function shownText(name: string, label: string, text: string): FormField {
    return { type: "paragraph", name, label, defaultValue: text, lineHeight: text.split("\n").length, disabled: true };
}

function isShownText(field: FormField): field is ParagraphField {
    return field.type === "paragraph" && field.disabled === true;
}

/** How a read-only text reads in a description: "Label: text", or "Label:" with its lines below. */
function describeShown(field: Readonly<{ label: string; defaultValue?: string | undefined }>): string {
    const text = field.defaultValue ?? "";
    return text.includes("\n") ? `${field.label}:\n${text}` : `${field.label}: ${text}`;
}

/** A group's read-only text under its label, or undefined when it has none. */
function describeGroup(group: FormFieldGroup): string | undefined {
    const shown = group.fields.filter(isShownText);
    return shown.length === 0 ? undefined : [group.label, ...shown.map(describeShown)].join("\n");
}

/** The group without its read-only text, or undefined when that leaves it empty. */
function withoutShownText(group: FormFieldGroup): FormFieldGroup | undefined {
    const kept = group.fields.filter((field: FormField): boolean => !isShownText(field));
    if (kept.length === group.fields.length) {
        return group;
    }

    return kept.length === 0 ? undefined : { ...group, fields: kept };
}

function isDefined<Value>(value: Value | undefined): value is Value {
    return value !== undefined;
}

/**
 * `form` as the Reddit apps show it whole: each read-only text moves into the description, in order, after the
 * description's own sentences, a group's under the group's label, each parted from the next by a blank line. A group
 * left empty goes; every other field stays where it is. Only the UI route edge calls this (src/server/clientLayout.ts).
 */
export function forApps(form: Form): Form {
    const sections = form.fields
        .map((field: FormField): string | undefined => {
            if (field.type === "group") {
                return describeGroup(field);
            }

            return isShownText(field) ? describeShown(field) : undefined;
        })
        .filter(isDefined);
    if (sections.length === 0) {
        return form;
    }

    const fields = form.fields
        .map((field: FormField): FormField | undefined => {
            if (field.type === "group") {
                return withoutShownText(field);
            }

            return isShownText(field) ? undefined : field;
        })
        .filter(isDefined);
    return { ...form, description: [form.description, ...sections].filter(isDefined).join("\n\n"), fields };
}
