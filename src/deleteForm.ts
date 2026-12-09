import type { Form } from "@devvit/web/shared";
import { getPin } from "./configuration/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import type { LivePostView } from "./rotation/index.js";
import { choiceField, describe } from "./threadFieldLayouts.js";
import { CONFIRM, THREAD_FIELDS } from "./threadFields.js";
import { threadField } from "./threadForms.js";

// The delete form: what deleting forgets and keeps, and a required choice to end the thread first, delete it, or keep
// it. It carries the thread and its fingerprint as opened.

type Option = Readonly<{ label: string; value: string }>;

/** What the delete form shows. */
export interface DeleteView {
    readonly config: ThreadConfig;
    readonly fingerprint: string;
    readonly livePost: LivePostView | undefined;
    /** Whether the thread form held changes it did not save. */
    readonly unsavedEdits: boolean;
}

function describeKeptPost(view: DeleteView): string {
    if (view.livePost === undefined) {
        return "It has no live post.";
    }

    return getPin(view.config).kind === "none"
        ? `Its live post "${view.livePost.title}" stays as it is, open.`
        : `Its live post "${view.livePost.title}" stays as it is, pinned and open, and its slot is free for Pin to slot.`;
}

/** The delete form's Choice's standing help. */
export const DELETE_CHOICE_HELP =
    "Continue does what you choose. Ending first gives the live post its final note, unpins and locks it. Keep changes nothing.";

/** End it first, offered while the thread has a live post to end: an ended thread's ending is already under way. */
function endFirstOptions(view: DeleteView): Option[] {
    const { name } = view.config;
    return view.livePost === undefined || view.config.ended === true
        ? []
        : [
              {
                  label: `End ${name}, then delete it: its live post gets its final note, is unpinned and locked`,
                  value: CONFIRM.endThenDelete,
              },
          ];
}

/**
 * The delete form: what deleting forgets and keeps, and a required choice to end the thread first, delete it, or keep
 * it.
 */
export function layOutDelete(view: DeleteView): Form {
    const { name } = view.config;
    const options: Option[] = [
        ...endFirstOptions(view),
        { label: `Delete ${name}: its live post stays pinned and open`, value: CONFIRM.delete },
        { label: `Keep ${name}`, value: CONFIRM.keep },
    ];
    return {
        title: `Delete ${name}?`,
        description: describe([
            `Deleting is final. Sticky Manager forgets ${name}.`,
            describeKeptPost(view),
            "A thread added later under the same name starts with a new post.",
            view.unsavedEdits ? "Your changes in the thread form were not saved." : undefined,
        ]),
        fields: [
            threadField(name, view.fingerprint),
            choiceField(
                {
                    name: THREAD_FIELDS.confirm,
                    label: "Choice",
                    options,
                    chosen: undefined,
                    standing: DELETE_CHOICE_HELP,
                },
                {},
            ),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}
