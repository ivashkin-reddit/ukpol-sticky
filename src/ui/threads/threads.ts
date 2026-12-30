import type { UiResponse } from "@devvit/web/shared";
import { showHelp, MANAGING_THREADS } from "../help/index.js";
import { draft } from "./creation/drafts.js";
import { OPEN } from "./fields/threadFields.js";
import type { ThreadsFormEvent } from "./fields/threadFields.js";
import { CHOOSE_NOTICE } from "./fields/threadText.js";
import { confirmationValue } from "./fields/threadTokens.js";
import { authorise } from "./forms/threadAccess.js";
import type { ThreadFormContext } from "./forms/threadAccess.js";
import { FRESH, showAdd, showThread, showThreads } from "./forms/threadViews.js";
import { showImport } from "./imports/importView.js";
import { offerRecovery } from "./imports/recovery.js";
import { pauseAll } from "./lifecycle/pauseAll.js";
import { reviewWrite } from "./recovery/writeReview.js";

// "Sticky Manager threads": a subreddit menu item that answers with the threads form, which opens a thread's form, the
// add form, the import form or help. Each checks the caller and the Everything or Posts permission before it reads anything
// else. The forms' own submissions are served by editThread.ts, editTexts.ts, deleteThread.ts, addThread.ts and
// importThreads.ts.

/** The subreddit menu item: the threads form. */
export async function onThreadsMenu(_event: unknown, context: ThreadFormContext<"menu">): Promise<UiResponse> {
    const access = await authorise(context, "the threads menu");
    return access.kind === "refused"
        ? access.response
        : ((await offerRecovery(context)) ?? (await showThreads(context, undefined)));
}

/** What one of Open's actions opens: the add form, the import form or help; undefined for any other choice. */
async function openAction(
    open: string | undefined,
    context: ThreadFormContext<"manage">,
): Promise<UiResponse | undefined> {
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
    context: ThreadFormContext<"manage">,
    moderator: string,
): Promise<UiResponse | undefined> {
    const { open } = event;
    if (open === "action:pauseAll" || confirmationValue(open, "pause") !== undefined) {
        return await pauseAll(event, { pauseRunning: context.pauseRunning }, moderator);
    }
    if (confirmationValue(open, "review") !== undefined || confirmationValue(open, "resolve") !== undefined) {
        return await reviewWrite(
            event,
            {
                pendingReviews: context.pendingReviews,
                appSlug: context.appSlug,
                subredditId: context.subredditId,
                reconcileWrite: context.reconcileWrite,
            },
            moderator,
        );
    }
    return await openAction(open, context);
}
/** The threads form's submission: the chosen thread's form, the add form, the import form or help. */
export async function onThreadsForm(
    event: ThreadsFormEvent,
    context: ThreadFormContext<"manage">,
): Promise<UiResponse> {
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
