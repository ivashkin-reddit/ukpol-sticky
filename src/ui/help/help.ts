import type { UiResponse } from "@devvit/web/shared";
import type { NotAModerator } from "../../access/index.js";
import { accessPorts } from "../../composition/index.js";
import type { ModeratorsContext } from "../../composition/index.js";
import { FORM_UNREADABLE_NOTICE } from "../shared/displayText.js";
import { HELP_FORM_NAME, layOutHelp } from "./helpForm.js";
import { findTopic, FULL_GUIDE, FULL_GUIDE_URL, GETTING_STARTED } from "./helpTopics.js";
import type { HelpTopic } from "./helpTopics.js";

// "Sticky Manager help": a subreddit menu item that answers with the help form, which shows the topic a moderator
// chooses or navigates to the full guide. Any moderator may read it, as any may see the status: each handler identifies
// the caller before anything else. Help reads nothing stored, writes nothing, and navigates only to FULL_GUIDE_URL.

/** A help form submission's topic, as submitted, not yet checked. */
export type HelpFormEvent = Readonly<{ topic: string | undefined }>;

function refuse(caller: NotAModerator, subredditName: string): UiResponse {
    const who = caller.username === undefined ? "a request with no user" : `u/${caller.username}`;
    console.warn(`Refused help to ${who}: not a moderator of r/${subredditName}.`);
    return { showToast: `Only moderators of r/${subredditName} can see Sticky Manager's help.` };
}

/** The help form on `topic`, with `notice` after what the form is for. */
export function showHelp(topic: HelpTopic, notice: string | undefined): UiResponse {
    return { showForm: { name: HELP_FORM_NAME, form: layOutHelp(topic, notice) } };
}

/** The full guide, the topic chosen, or, for a choice no form offers, Getting started saying so. */
function answer(topicId: string | undefined): UiResponse {
    if (topicId === FULL_GUIDE.id) {
        return { navigateTo: FULL_GUIDE_URL };
    }

    const topic = findTopic(topicId);
    return topic === undefined ? showHelp(GETTING_STARTED, FORM_UNREADABLE_NOTICE) : showHelp(topic, undefined);
}

/** The subreddit menu item: help on Getting started, for a moderator. */
export async function onHelpMenu(_event: unknown, context: ModeratorsContext): Promise<UiResponse> {
    const caller = await accessPorts(context).identifyCaller();
    return caller.kind === "moderator" ? showHelp(GETTING_STARTED, undefined) : refuse(caller, context.subredditName);
}

/** The help form's submission: the topic chosen, or the full guide. */
export async function onHelpForm(event: HelpFormEvent, context: ModeratorsContext): Promise<UiResponse> {
    const caller = await accessPorts(context).identifyCaller();
    return caller.kind === "moderator" ? answer(event.topic) : refuse(caller, context.subredditName);
}
