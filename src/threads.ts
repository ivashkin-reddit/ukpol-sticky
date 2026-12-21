import type { UiResponse } from "@devvit/web/shared";
import { draft } from "./drafts.js";
import { showHelp } from "./help.js";
import { MANAGING_THREADS } from "./helpTopics.js";
import { pauseAll } from "./pauseAll.js";
import { offerRecovery } from "./recovery.js";
import { authorise } from "./threadAccess.js";
import type { ThreadsContext } from "./threadAccess.js";
import { OPEN } from "./threadFields.js";
import { CHOOSE_NOTICE } from "./threadText.js";
import { FRESH, showAdd, showImport, showThread, showThreads } from "./threadViews.js";
import { reviewWrite } from "./writeReview.js";

// "Sticky Manager threads": a subreddit menu item that answers with the threads form, which opens a thread's form, the
// add form, the import form or help. Each checks the caller and the Everything or Posts permission before it reads anything
// else. The forms' own submissions are served by editThread.ts, editTexts.ts, deleteThread.ts, addThread.ts and
// importThreads.ts.

/** A threads form submission's choice, as submitted, not yet checked. */

export type ThreadsFormEvent = Readonly<{
    open: string | undefined;
    decision?: string | undefined;
    resultId?: string | undefined;
}>;

/** The subreddit menu item: the threads form. */
export async function onThreadsMenu(_event: unknown, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "the threads menu");
    return access.kind === "refused"
        ? access.response
        : ((await offerRecovery(context)) ?? (await showThreads(context, undefined)));
}

/** What one of Open's actions opens: the add form, the import form or help; undefined for any other choice. */
async function openAction(open: string | undefined, context: ThreadsContext): Promise<UiResponse | undefined> {
    if (
        open !== undefined &&
        (open === "action:drafts" || open.startsWith("duplicate:") || open.startsWith("template:"))
    ) {
        return await draft(open, context);
    }
    switch (open) {
        case OPEN.add:
            return (await offerRecovery(context)) ?? (await showAdd(FRESH, context));
        case OPEN.import:
            return await showImport(FRESH, context);
        case OPEN.help:
            return showHelp(MANAGING_THREADS, undefined);
        case undefined:
        default:
            return undefined;
    }
}

async function management(
    event: ThreadsFormEvent,
    context: ThreadsContext,
    moderator: string,
): Promise<UiResponse | undefined> {
    const { open } = event;
    if (open === "action:pauseAll" || open?.startsWith("pause:") === true) {
        return await pauseAll(event, context, moderator);
    }
    if (open?.startsWith("review:") === true || open?.startsWith("resolve:") === true) {
        return await reviewWrite(event, context, moderator);
    }
    return await openAction(open, context);
}
/** The threads form's submission: the chosen thread's form, the add form, the import form or help. */
export async function onThreadsForm(event: ThreadsFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "the threads form");
    if (access.kind === "refused") {
        return access.response;
    }

    const { open } = event;
    const action = await management(event, context, access.moderator.username);
    if (action !== undefined) {
        return action;
    }

    return open?.startsWith(OPEN.thread) === true
        ? await showThread(open.slice(OPEN.thread.length), FRESH, context)
        : await showThreads(context, CHOOSE_NOTICE);
}
