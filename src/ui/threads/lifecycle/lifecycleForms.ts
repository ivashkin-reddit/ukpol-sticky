import type { Form, FormField } from "@devvit/web/shared";
import type { ThreadConfig } from "../../../configuration/views.js";
import type { LivePostView } from "../../../rotation/views.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, describe, identityField } from "../../shared/selectFields.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { finalNoteField } from "../fields/threadFieldLayouts.js";
import { END_NOW, ROTATE_NOW, THREAD_FIELDS } from "../fields/threadFields.js";
import { lifecycleToken, livePostToken } from "../fields/threadTokens.js";

// The forms that ask before a lifecycle action: End now and Rotate now. Each carries the settings version
// and the live post shown at review, including the absence of a post.

const UNSAVED = "Your changes in the thread form were not saved.";

/** The live post a lifecycle form names. */
export type NamedPost = Pick<LivePostView, "postId" | "title">;

export function lifecycleField(name: string, fingerprint: string, post: NamedPost | undefined): FormField {
    return identityField(THREAD_FIELDS.thread, "Thread", {
        label: post === undefined ? name : `${name} (${post.postId})`,
        value: lifecycleToken(fingerprint, name, post?.postId ?? null),
    });
}

/** What the End now form shows. */
export interface EndNowView {
    readonly config: ThreadConfig;
    readonly fingerprint: string;
    readonly livePost: NamedPost | undefined;
    /** Whether the thread form held changes it did not save. */
    readonly unsavedEdits: boolean;
    /** The moderator's final note, when the form is shown again; undefined shows the stored one. */
    readonly finalNote: string | undefined;
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** What ending does to the thread's live post, if it has one. */
function describeEnding(config: ThreadConfig, livePost: NamedPost | undefined): string {
    return livePost === undefined
        ? `${config.name} has no live post, so ending it only marks it ended, keeping the final note below.`
        : `End ${config.name} now: its live post "${livePost.title}" will be unpinned and locked without a replacement. Leave the final note blank to skip it.`;
}

function endChoice({ config, livePost, help }: EndNowView): FormField {
    const options = [
        {
            label:
                livePost === undefined
                    ? `Mark ${config.name} as ended`
                    : `End ${config.name} now: lock and unpin its live post`,
            value: END_NOW.end,
        },
        { label: `Keep ${config.name} as it is`, value: END_NOW.keep },
    ];
    return choiceField(
        {
            name: THREAD_FIELDS.confirm,
            label: "Choice",
            options,
            chosen: undefined,
            standing: livePost === undefined ? THREAD_PROMPTS.confirm : THREAD_PROMPTS.endConfirm,
        },
        help,
    );
}

/**
 * The End now form: what ending does, the final note to end with, and a required choice. The final note is offered
 * even without a live post: an empty paragraph arrives absent, so a form that sometimes left it out could not tell a
 * note cleared from one never shown, and ending would erase the stored note.
 */
export function layOutEndNow(view: EndNowView): Form {
    const { config, livePost } = view;
    return {
        title: `End ${config.name}?`,
        description: describe([
            describeEnding(config, livePost),
            view.notice,
            `${config.name} stays listed as ended until you delete it or start it again.`,
            view.unsavedEdits ? UNSAVED : undefined,
        ]),
        fields: [
            lifecycleField(config.name, view.fingerprint, livePost),
            finalNoteField(view.finalNote ?? config.finalNote ?? "", view.help),
            endChoice(view),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}

/** What the Rotate now form shows. */
export interface RotateNowView {
    readonly hold?: Date | undefined;
    readonly config: ThreadConfig;
    /** The thread's fingerprint as opened: the live post token carries one, though Rotate now checks only the post. */
    readonly fingerprint: string;
    readonly livePost: NamedPost;
    /** Whether the thread form held changes it did not save. */
    readonly unsavedEdits: boolean;
}

/** The Rotate now form: what rotating does, and a required choice. */
export function layOutRotateNow(view: RotateNowView): Form {
    const { config, livePost } = view;
    const options = [
        { label: `Rotate ${config.name} now: publish a new live post`, value: ROTATE_NOW.rotate },
        { label: "Keep the current live post", value: ROTATE_NOW.keep },
    ];
    return {
        title: `Rotate ${config.name} now?`,
        description: describe([
            `Rotate ${config.name} now: a new live post replaces "${livePost.title}", which is retired as at a scheduled rotation.`,
            view.hold === undefined
                ? undefined
                : `Automatic posts are on hold until ${view.hold.toISOString()}. Rotate now bypasses this hold once.`,
            "Its next rotation counts from the new post.",
            config.sunset === true ? "Its sunset carries over to the new post." : undefined,
            view.unsavedEdits ? UNSAVED : undefined,
        ]),
        fields: [
            identityField(THREAD_FIELDS.livePost, "Live post", {
                label: livePost.title,
                value: livePostToken(view.fingerprint, livePost.postId, config.name),
            }),
            choiceField(
                {
                    name: THREAD_FIELDS.confirm,
                    label: "Choice",
                    options,
                    chosen: undefined,
                    standing: THREAD_PROMPTS.confirm,
                },
                {},
            ),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}
