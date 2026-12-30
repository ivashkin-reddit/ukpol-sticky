import type { Form, FormField } from "@devvit/web/shared";
import type { PostRef } from "../../changes/views.js";
import { HIGHLIGHT_LABELS, labelName, MAX_HIGHLIGHTS, OLD_REDDIT_SLOTS } from "../../highlights/views.js";
import type { HighlightEntry, HighlightLabel, HighlightsView } from "../../highlights/views.js";
import type { ManagingThread } from "../../rotation/views.js";
import { PIN_PROMPTS } from "../shared/fieldPrompts.js";
import { shownText } from "../shared/shownText.js";

// The pin form: which post, the highlights now, and the slot, label and (when all six are taken) the post to give up.
// The post travels in a one-option select, as Devvit forms have no hidden fields; the server checks it again.

/** The pin form's name, as devvit.json declares it. */
export const PIN_FORM_NAME = "pinForm";
export const PIN_FIELDS = {
    post: "post",
    slot: "slot",
    label: "label",
    confirm: "confirmUnpin",
    highlights: "highlights-now",
} as const;
/** The slot choice for "Not pinned", and the label choice for none. */
export const NOT_PINNED = "none";
export const NO_LABEL = "none";
/** The "To make room" choice that pins nothing, leaving the highlights as they are. */
export const KEEP_PINNED = "keep";

/** What the form is for: its description's first sentence. */
const PIN_PURPOSE = "Pin this post into one of the subreddit's six highlight slots, or unpin it.";

/** What the pin form shows. */
export interface PinView {
    readonly post: PostRef;
    readonly highlights: HighlightsView;
    /** The thread config whose live post the post is; undefined for any other post. */
    readonly managedBy: ManagingThread | undefined;
    /** A line the description opens with, such as why the form is shown again. */
    readonly notice: string | undefined;
    /** The moderator's slot and label, when the form is shown again to confirm the post Reddit would unpin. */
    readonly chosen?: PinChoices | undefined;
}

/** The slot (undefined for "Not pinned") and label (undefined for "None") a moderator chose. */
export type PinChoices = Readonly<{ slot: number | undefined; label: HighlightLabel | undefined }>;

/** The slot the form chooses: the moderator's while the form still offers it, else the post's own, else the next free. */
function chosenSlot(view: PinView, offered: readonly number[], usual: number): string {
    if (view.chosen === undefined) {
        return String(usual);
    }

    const { slot } = view.chosen;
    if (slot === undefined) {
        return NOT_PINNED;
    }

    return offered.includes(slot) ? String(slot) : String(usual);
}

type Option = Readonly<{ label: string; value: string }>;

function slotName(slot: number): string {
    return slot <= OLD_REDDIT_SLOTS ? `${String(slot)} (old.reddit sticky)` : String(slot);
}

function listHighlights(entries: readonly HighlightEntry[]): string {
    if (entries.length === 0) {
        return "None pinned.";
    }

    return entries
        .map((entry: HighlightEntry, index: number): string => {
            const label = labelName(entry.label) ?? "no label";
            const details = index < OLD_REDDIT_SLOTS ? `${label}, old.reddit sticky` : label;
            return `${String(index + 1)}. "${entry.post.title}" (${details})`;
        })
        .join("\n");
}

function managedNote(managedBy: ManagingThread | undefined): string | undefined {
    if (managedBy === undefined || managedBy.pin.kind === "none") {
        return undefined;
    }

    return managedBy.pin.kind === "slot"
        ? `This is thread config ${managedBy.configName}'s live post; it returns to slot ${String(managedBy.pin.slot)} at its next rotation.`
        : `This is thread config ${managedBy.configName}'s live post; each new live post takes its slot.`;
}

function slotField(view: PinView): FormField {
    const ids = view.highlights.entries.map((entry: HighlightEntry): string => entry.post.id);
    const current = ids.indexOf(view.post.id) + 1;
    const others = ids.filter((id: string): boolean => id !== view.post.id).length;
    const highest = Math.min(others + 1, MAX_HIGHLIGHTS);
    const slots = Array.from({ length: highest }, (_unused: unknown, index: number): number => index + 1);
    return {
        type: "select",
        name: PIN_FIELDS.slot,
        label: "Slot",
        options: [
            ...slots.map((slot: number): Option => ({ label: slotName(slot), value: String(slot) })),
            { label: "Not pinned", value: NOT_PINNED },
        ],
        defaultValue: [chosenSlot(view, slots, current === 0 ? highest : current)],
        required: true,
        helpText: PIN_PROMPTS.slot,
    };
}

function labelField(view: PinView): FormField {
    const current = view.highlights.entries.find((entry: HighlightEntry): boolean => entry.post.id === view.post.id);
    const fallback: HighlightLabel | undefined = view.managedBy === undefined ? undefined : "megathread";
    const usual = current === undefined ? fallback : current.label;
    const chosen = view.chosen === undefined ? usual : view.chosen.label;
    return {
        type: "select",
        name: PIN_FIELDS.label,
        label: "Label",
        options: [
            ...HIGHLIGHT_LABELS.map((label: HighlightLabel): Option => ({
                label: labelName(label) ?? label,
                value: label,
            })),
            { label: "None", value: NO_LABEL },
        ],
        defaultValue: [chosen ?? NO_LABEL],
        required: true,
        helpText: PIN_PROMPTS.label,
    };
}

/**
 * When all six are taken, a required choice: unpin the post Reddit would drop (its ID, so a changed list asks again),
 * or keep the highlights as they are. Save stays blocked until one is chosen.
 */
function confirmField(wouldUnpin: PostRef | undefined): FormField[] {
    return wouldUnpin === undefined
        ? []
        : [
              {
                  type: "select",
                  name: PIN_FIELDS.confirm,
                  label: "To make room",
                  helpText: `All six highlights are taken: pinning this post unpins "${wouldUnpin.title}".`,
                  options: [
                      { label: `Unpin "${wouldUnpin.title}" to make room`, value: wouldUnpin.id },
                      { label: `Keep "${wouldUnpin.title}" pinned (pin nothing)`, value: KEEP_PINNED },
                  ],
                  required: true,
              },
          ];
}

/** The pin form: the post, the highlights now, then the slot, the label and any confirmation, above Save. */
export function layOutPinForm(view: PinView): Form {
    const description = [PIN_PURPOSE, view.notice, managedNote(view.managedBy)]
        .filter((line: string | undefined): line is string => line !== undefined)
        .join(" ");
    return {
        title: "Pin to slot",
        description,
        fields: [
            {
                type: "select",
                name: PIN_FIELDS.post,
                label: "Post",
                options: [{ label: view.post.title, value: view.post.id }],
                defaultValue: [view.post.id],
                required: true,
                helpText: PIN_PROMPTS.post,
            },
            shownText(PIN_FIELDS.highlights, "Highlights now", listHighlights(view.highlights.entries)),
            slotField(view),
            labelField(view),
            ...confirmField(view.highlights.wouldUnpin),
        ],
        acceptLabel: "Save",
        cancelLabel: "Cancel",
    };
}
