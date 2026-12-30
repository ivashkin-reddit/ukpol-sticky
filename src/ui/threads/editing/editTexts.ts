import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/views.js";
import type { ChangeOutcome, ThreadConfig } from "../../../configuration/views.js";
import type { OwnTextRecord } from "../../../rotation/views.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { OWN_TEXT, TEXT_FORM_PLACES, TEXT_FORM_TEXTS, textValuesOf, THREAD_FIELDS } from "../fields/threadFields.js";
import type { TextValues } from "../fields/threadFields.js";
import { mergeOver, redisplayToken, textFieldFingerprints } from "../fields/threadMerge.js";
import {
    EMPTY_TEXT_HELP,
    keptOwnTextToast,
    NOTHING_TO_CHANGE,
    OWN_TEXT_CHOICE_NOTICE,
    repeatedToast,
    savedToast,
} from "../fields/threadText.js";
import { readThreadToken } from "../fields/threadTokens.js";
import type { ThreadToken } from "../fields/threadTokens.js";
import { authorise } from "../forms/threadAccess.js";
import type { ThreadFormContext } from "../forms/threadAccess.js";
import { answerUnsaved } from "../forms/threadAnswers.js";
import type { MergedReshow, Reshow } from "../forms/threadAnswers.js";
import { readSubmittedThread } from "../forms/threadViews.js";
import { showText } from "./textViews.js";

// The text form's submission: saves a thread's body and end note through the change path. When the body changes and
// the live post has its own text, the moderator chooses whether the new body replaces it, or it stays until the post
// rotates.

/** A text form submission, each field as submitted, not yet checked. An empty paragraph arrives absent. */
export type TextFormEvent = Readonly<{
    thread: string | undefined;
    body: string | undefined;
    endNote: string | undefined;
    finalNote: string | undefined;
    ownText: string | undefined;
}>;

/** What happens to the live post's own text: nothing when it has none or the body is unchanged; else the choice. */
type OwnTextDecision = "ask" | "keep" | "none" | "replace";

/** A save of the texts, as the moderator submitted it. */
interface TextSave {
    readonly moderator: Moderator;
    readonly values: TextValues;
    /** The version and field values the moderator saw before editing. */
    readonly opened: ThreadToken;
    readonly running: boolean;
    readonly ownText: OwnTextDecision;
}

function decideOwnText(
    bodyChanges: boolean,
    ownText: OwnTextRecord | undefined,
    choice: string | undefined,
): OwnTextDecision {
    if (!bodyChanges || ownText === undefined) {
        return "none";
    }

    if (choice === OWN_TEXT.replace) {
        return "replace";
    }

    return choice === OWN_TEXT.keep ? "keep" : "ask";
}

function savedTextToast(outcome: Extract<ChangeOutcome, Readonly<{ kind: "saved" }>>, submitted: TextSave): string {
    const { entry } = outcome;
    if (entry.kind !== "thread") {
        return repeatedToast(submitted.opened.configName);
    }

    return submitted.ownText === "keep" ? keptOwnTextToast(entry) : savedToast(entry, submitted.running);
}

/** How the text form is shown again: with the moderator's texts, or after a conflict merged over the thread now. */
function reshowTexts(submitted: TextSave, context: ThreadFormContext<"text">): Reshow {
    const { configName } = submitted.opened;
    const showWith =
        (values: TextValues): Reshow["again"] =>
        async (help: FieldHelp, notice: string | undefined, compared?: ThreadConfig): Promise<UiResponse> => {
            const opened = redisplayToken(submitted.opened, compared, textFieldFingerprints);
            return await showText(configName, { values, help, notice, opened }, context);
        };
    return {
        moderator: submitted.moderator.username,
        configName,
        what: "change to the texts",
        places: TEXT_FORM_PLACES,
        shown: TEXT_FORM_TEXTS,
        again: showWith(submitted.values),
        merge: (current: ThreadConfig): MergedReshow | undefined => {
            const merged = mergeOver({
                submitted: submitted.values,
                current: textValuesOf(current),
                opened: submitted.opened.fields,
                fields: TEXT_FORM_TEXTS,
            });
            return merged === undefined ? undefined : { clashing: merged.clashing, again: showWith(merged.values) };
        },
    };
}

async function answer(
    outcome: ChangeOutcome,
    submitted: TextSave,
    context: ThreadFormContext<"text">,
): Promise<UiResponse> {
    const { configName } = submitted.opened;
    switch (outcome.kind) {
        case "saved":
            return { showToast: savedTextToast(outcome, submitted) };
        case "repeated":
            return { showToast: repeatedToast(configName) };
        case "unchanged":
            return { showToast: NOTHING_TO_CHANGE };
        case "busy":
        case "conflict":
        case "refused":
        case "stale":
        case "unreadable":
            return await answerUnsaved(outcome, reshowTexts(submitted, context), context);
    }
}

async function commitTexts(submitted: TextSave, context: ThreadFormContext<"text">): Promise<UiResponse> {
    const { configName } = submitted.opened;
    const outcome = await context.editText({
        configName,
        fingerprint: submitted.opened.fingerprint,
        texts: submitted.values,
        moderator: submitted.moderator.username,
        dropOwnText: submitted.ownText === "replace",
    });
    return await answer(outcome, submitted, context);
}

type TextSubmission = Readonly<{
    event: TextFormEvent;
    token: ThreadToken;
    current: ThreadConfig;
    moderator: Moderator;
}>;

/** Saves texts with a body; a new body over own text with no choice made asks for one first. */
async function saveWithBody(
    submission: TextSubmission,
    values: TextValues,
    context: ThreadFormContext<"text">,
): Promise<UiResponse> {
    const { event, token, current, moderator } = submission;
    const livePost = await context.readLivePost(token.configName);
    const ownText = decideOwnText(values.body !== current.body, livePost?.ownText, event.ownText);
    if (ownText === "ask") {
        console.log(
            `u/${moderator.username} changed the body of thread config ${token.configName}, whose live post has its own text; asked whether the new body replaces it.`,
        );
        return await showText(
            token.configName,
            { values, help: {}, notice: OWN_TEXT_CHOICE_NOTICE, opened: token },
            context,
        );
    }

    const submitted: TextSave = {
        moderator,
        values,
        opened: token,
        running: current.enabled,
        ownText,
    };
    return await commitTexts(submitted, context);
}

/** Saves the submitted texts; an empty body shows the form again. */
async function saveTexts(submission: TextSubmission, context: ThreadFormContext<"text">): Promise<UiResponse> {
    const { event, token } = submission;
    const values: TextValues = {
        body: event.body ?? "",
        endNote: event.endNote ?? "",
        finalNote: event.finalNote ?? "",
    };
    return values.body === ""
        ? await showText(
              token.configName,
              { values, help: { [THREAD_FIELDS.body]: EMPTY_TEXT_HELP }, notice: undefined, opened: token },
              context,
          )
        : await saveWithBody(submission, values, context);
}

/** The text form's submission. Its thread is read from the form as untrusted and found in the stored list. */
export async function onTextForm(event: TextFormEvent, context: ThreadFormContext<"text">): Promise<UiResponse> {
    const access = await authorise(context, "a text change");
    if (access.kind === "refused") {
        return access.response;
    }

    const thread = await readSubmittedThread(readThreadToken(event.thread), access.moderator, context);
    return thread.kind === "missing"
        ? thread.response
        : await saveTexts(
              { event, token: thread.token, current: thread.current, moderator: access.moderator },
              context,
          );
}
