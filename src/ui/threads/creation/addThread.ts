import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/index.js";
import type { ChangeOutcome, ThreadConfig } from "../../../configuration/index.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { ADD_FORM_PLACES, START, THREAD_FIELDS } from "../fields/threadFields.js";
import type { AddValues } from "../fields/threadFields.js";
import { readSettings, submittedSettings } from "../fields/threadSettings.js";
import type { SettingsEvent } from "../fields/threadSettings.js";
import { EMPTY_TEXT_HELP, NOT_OFFERED_NOTICE, repeatedToast, savedToast } from "../fields/threadText.js";
import { saveOrReview, showPreview } from "../forms/reviewStart.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import { answerUnsaved } from "../forms/threadAnswers.js";
import type { Again } from "../forms/threadViews.js";
import { showAdd } from "../forms/threadViews.js";
import { offerRecovery } from "../imports/recovery.js";

// The add form's submission: adds a thread through the change path, running or paused. A running thread publishes its
// first live post at the refresh the change path requests.

/** An add form submission, each field as submitted, not yet checked. An empty paragraph arrives absent. */
export type AddFormEvent = SettingsEvent &
    Readonly<{
        name: string | undefined;
        body: string | undefined;
        endNote: string | undefined;
        finalNote: string | undefined;
        start: string | undefined;
    }>;

/** The thread config the form describes; or the form again, with help, when it cannot be read as one. */
type AddRead =
    | Readonly<{ kind: "invalid"; again: Omit<Again<never>, "values"> }>
    | Readonly<{ kind: "read"; config: ThreadConfig }>;

function submittedAdd(event: AddFormEvent): AddValues {
    return {
        ...submittedSettings(event),
        name: event.name ?? "",
        body: event.body ?? "",
        endNote: event.endNote ?? "",
        finalNote: event.finalNote ?? "",
        start: event.start === START.running ? START.running : START.paused,
    };
}

/** The new thread config, once every choice is one the form offers and the body is not empty. */
function readAdd(event: AddFormEvent, values: AddValues): AddRead {
    const read = readSettings(event);
    const start = Object.values(START).find((candidate: string): boolean => candidate === event.start);
    if (read.kind === "invalid" || start === undefined) {
        return { kind: "invalid", again: read.kind === "invalid" ? read : { help: {}, notice: NOT_OFFERED_NOTICE } };
    }

    if (values.body === "") {
        return { kind: "invalid", again: { help: { [THREAD_FIELDS.body]: EMPTY_TEXT_HELP }, notice: undefined } };
    }

    return {
        kind: "read",
        config: {
            name: values.name,
            ...read.settings,
            enabled: start === START.running,
            body: values.body,
            ...(values.endNote === "" ? {} : { endNote: values.endNote }),
            ...(values.finalNote === "" ? {} : { finalNote: values.finalNote }),
        },
    };
}

async function answer(
    outcome: ChangeOutcome,
    submitted: Readonly<{ moderator: Moderator; config: ThreadConfig; values: AddValues; review: string | undefined }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const configName = submitted.config.name;
    switch (outcome.kind) {
        case "saved":
            return {
                showToast:
                    outcome.entry.kind === "thread"
                        ? savedToast(outcome.entry, submitted.config.enabled)
                        : repeatedToast(configName),
            };
        case "repeated":
        case "unchanged":
            return { showToast: repeatedToast(configName) };
        case "busy":
        case "conflict":
        case "refused":
        case "stale":
        case "unreadable": {
            const again = async (help: FieldHelp, notice: string | undefined): Promise<UiResponse> =>
                await showAdd({ values: submitted.values, help, notice }, context);
            const reshow = { moderator: submitted.moderator.username, configName, what: "addition" };
            // A new thread was opened as nothing, so the add form has nothing to merge.
            const merge = (): undefined => undefined;
            return await answerUnsaved(
                outcome,
                { ...reshow, places: ADD_FORM_PLACES, shown: [], again, merge },
                context,
            );
        }
    }
}

async function commitAdd(
    submitted: Readonly<{ moderator: Moderator; config: ThreadConfig; values: AddValues; review: string | undefined }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const recovery = await offerRecovery(context);
    if (recovery !== undefined) {
        return recovery;
    }
    const outcome = await saveOrReview(
        {
            change: { kind: "add", config: submitted.config },
            expected: { kind: "none" },
            moderator: submitted.moderator.username,
            dropOwnText: false,
        },
        { review: submitted.review, mode: submitted.config.enabled ? "start" : "save" },
        context,
    );
    if (outcome.kind === "preview") {
        return showPreview(
            await showAdd({ values: submitted.values, help: {}, notice: undefined }, context),
            outcome.data,
        );
    }
    return await answer(outcome, submitted, context);
}

/** The add form's submission: the new thread, checked by the change path, which refuses a name already taken. */
export async function onAddForm(event: AddFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "a new thread");
    if (access.kind === "refused") {
        return access.response;
    }

    const values = submittedAdd(event);
    const read = readAdd(event, values);
    if (read.kind === "invalid") {
        console.warn(`u/${access.moderator.username}'s add form held a value it does not take; showed it again.`);
        return await showAdd({ values, ...read.again }, context);
    }

    return await commitAdd({ moderator: access.moderator, config: read.config, values, review: event.review }, context);
}
