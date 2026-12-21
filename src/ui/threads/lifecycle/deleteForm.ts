import type { Form } from "@devvit/web/shared";
import { getPin, lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { LivePostView } from "../../../rotation/index.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, describe } from "../../shared/selectFields.js";
import { CONFIRM, THREAD_FIELDS } from "../fields/threadFields.js";
import { threadField } from "../forms/threadForms.js";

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

/** Whether the thread has ended but its live post is still to end: its ending was interrupted, or left to a refresh. */
function endingUnfinished(config: ThreadConfig, hasLivePost: boolean): boolean {
    return lifecycleOf(config) === "ended" && hasLivePost;
}

/**
 * Whether the delete form offers a plain delete: not to an ended thread whose ending is unfinished, which a plain delete
 * would leave half ended with no thread to finish it. The form's handler takes a plain delete only where this holds.
 */
export function offersPlainDelete(config: ThreadConfig, hasLivePost: boolean): boolean {
    return !endingUnfinished(config, hasLivePost);
}

function describeKeptPost(view: DeleteView): string {
    if (view.livePost === undefined) {
        return "It has no live post.";
    }

    if (endingUnfinished(view.config, true)) {
        return `Its ending is not finished: its live post "${view.livePost.title}" still has to get its final note and be unpinned and locked.`;
    }

    return getPin(view.config).kind === "none"
        ? `Its live post "${view.livePost.title}" stays as it is, open.`
        : `Its live post "${view.livePost.title}" stays as it is, pinned and open, and its slot is free for Pin to slot.`;
}

/** End it first, offered while the thread has a live post to end, an ended thread's whose ending is unfinished included. */
function endFirstOptions(view: DeleteView): Option[] {
    const { name } = view.config;
    return view.livePost === undefined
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
 * it. An ended thread whose ending is unfinished is not offered a plain delete, which would leave its live post half
 * ended with no thread to finish it.
 */
export function layOutDelete(view: DeleteView): Form {
    const { name } = view.config;
    const options: Option[] = [
        ...endFirstOptions(view),
        ...(offersPlainDelete(view.config, view.livePost !== undefined)
            ? [{ label: `Delete ${name}: its live post stays pinned and open`, value: CONFIRM.delete }]
            : []),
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
                    standing: THREAD_PROMPTS.deleteConfirm,
                },
                {},
            ),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}
