import type { FormField } from "@devvit/web/shared";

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
