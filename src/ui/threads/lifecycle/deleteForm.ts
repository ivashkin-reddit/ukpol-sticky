import type { Form } from "@devvit/web/shared";
import { offersPlainDelete } from "../../../configuration/views.js";
import type { ThreadConfig } from "../../../configuration/views.js";
import type { LivePostView } from "../../../rotation/views.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, describe } from "../../shared/selectFields.js";
import { CONFIRM, THREAD_FIELDS } from "../fields/threadFields.js";
import { lifecycleField } from "./lifecycleForms.js";

// The delete form: what deleting forgets and keeps, and a required choice to end the thread first, delete it, or keep
// it. It carries the settings version and the live post shown at review.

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

    if (!offersPlainDelete(view.config, true)) {
        return `Its ending is not finished: its live post "${view.livePost.title}" still needs attention. Finish ending the thread before deleting it.`;
    }

    return `Its live post "${view.livePost.title}" keeps its current pin and lock state unless you end it first.`;
}

/** End it first, offered while the thread has a live post to end, an ended thread's whose ending is unfinished included. */
function endFirstOptions(view: DeleteView): Option[] {
    const { name } = view.config;
    return view.livePost === undefined
        ? []
        : [
              {
                  label: `End ${name} first, then delete its settings`,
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
            ? [
                  {
                      label:
                          view.livePost === undefined
                              ? `Delete ${name} from Sticky Manager`
                              : `Delete ${name} and leave the post unchanged`,
                      value: CONFIRM.delete,
                  },
              ]
            : []),
        { label: `Keep ${name}`, value: CONFIRM.keep },
    ];
    return {
        title: `Delete ${name}?`,
        description: describe([
            `Sticky Manager will forget ${name}.`,
            describeKeptPost(view),
            "A thread added later under the same name starts with a new post.",
            view.unsavedEdits ? "Your changes in the thread form were not saved." : undefined,
        ]),
        fields: [
            lifecycleField(name, view.fingerprint, view.livePost),
            choiceField(
                {
                    name: THREAD_FIELDS.confirm,
                    label: "Choice",
                    options,
                    chosen: undefined,
                    standing: view.livePost === undefined ? THREAD_PROMPTS.confirm : THREAD_PROMPTS.deleteConfirm,
                },
                {},
            ),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}
