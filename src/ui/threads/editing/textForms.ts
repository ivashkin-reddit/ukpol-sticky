import type { Form, FormField } from "@devvit/web/shared";
import type { ThreadConfig } from "../../../configuration/views.js";
import type { LivePostView, OwnTextRecord } from "../../../rotation/views.js";
import { formatUtc } from "../../shared/displayText.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, describe, identityField } from "../../shared/selectFields.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { livePostTextField, textFields } from "../fields/threadFieldLayouts.js";
import { OWN_TEXT, textValuesOf, THREAD_FIELDS } from "../fields/threadFields.js";
import type { TextValues } from "../fields/threadFields.js";
import { textFieldFingerprints } from "../fields/threadMerge.js";
import { livePostToken } from "../fields/threadTokens.js";
import { threadField } from "../forms/threadForms.js";

// The threads forms for a thread's texts: its body, end note and final note, which every later post takes, and one live post's own
// text, which refreshes keep until that post rotates.

/** What the text form shows. */
export interface TextView {
    readonly config: ThreadConfig;
    readonly fingerprint: string;
    /** The fields' fingerprints the form carries: as it opened, when shown again before its change was checked. */
    readonly fields?: readonly string[] | undefined;
    /** The moderator's texts, when the form is shown again; undefined shows the stored ones. */
    readonly values: TextValues | undefined;
    /** The live post's own text, which a new body would replace; undefined when it has none. */
    readonly ownText: OwnTextRecord | undefined;
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** What each text form is for: its description's first sentences. */
const TEXT_PURPOSE =
    "The body applies to the live post now and to every later post. The end note is posted on each live post as it rotates; the final note when the thread ends.";
const LIVE_POST_TEXT_PURPOSE = "This post only, until it rotates. Reddit can't change titles.";

function ownTextField(ownText: OwnTextRecord | undefined, help: FieldHelp): FormField[] {
    if (ownText === undefined) {
        return [];
    }

    const replace = `Replace ${ownText.moderator === "" ? "the" : `u/${ownText.moderator}'s`} live post text (set ${formatUtc(ownText.at)}) with the new body`;
    const options = [
        { label: replace, value: OWN_TEXT.replace },
        { label: "Keep it until the next rotation", value: OWN_TEXT.keep },
    ];
    return [
        choiceField(
            {
                name: THREAD_FIELDS.ownText,
                label: "This live post's own text",
                options,
                chosen: undefined,
                standing: THREAD_PROMPTS.ownText,
            },
            help,
        ),
    ];
}

/** The text form: the thread's body, end note and final note, and what happens to its live post's own text. */
export function layOutText(view: TextView): Form {
    return {
        title: `${view.config.name}: text`,
        description: describe([TEXT_PURPOSE, view.notice]),
        fields: [
            threadField(view.config.name, view.fingerprint, view.fields ?? textFieldFingerprints(view.config)),
            ...textFields(view.values ?? textValuesOf(view.config), view.help),
            ...ownTextField(view.ownText, view.help),
        ],
        acceptLabel: "Save",
        cancelLabel: "Cancel",
    };
}

/** What the live post text form shows. */
export interface LivePostTextView {
    readonly configName: string;
    readonly livePost: LivePostView;
    /** The fingerprint of the post's text as Reddit held it when the form was opened. */
    readonly fingerprint: string;
    /** The moderator's text, when the form is shown again; otherwise the post's. */
    readonly text: string;
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** The live post text form: one live post's text, kept by refreshes until it rotates. */
export function layOutLivePostText(view: LivePostTextView): Form {
    const { livePost } = view;
    return {
        title: `${view.configName}: this live post's text`,
        description: describe([LIVE_POST_TEXT_PURPOSE, view.notice]),
        fields: [
            identityField(THREAD_FIELDS.livePost, "Live post", {
                label: livePost.title,
                value: livePostToken(view.fingerprint, livePost.postId, view.configName),
            }),
            livePostTextField(view.text, view.help),
        ],
        acceptLabel: "Save",
        cancelLabel: "Cancel",
    };
}
