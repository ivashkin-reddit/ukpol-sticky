import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../../access/views.js";
import type {
    ThreadsContext,
    ThreadFormContext,
    ThreadReads,
    RecoveryReads,
    RotationReads,
    WriteReviewContext,
    PauseContext,
} from "../../../composition/index.js";
import { notModeratorToast, PERMISSION_TOAST } from "../fields/threadText.js";

// Who may manage threads. Every threads route asks first, before it reads anything else: a moderator of the
// subreddit with the Everything or Posts permission.

/** Only the reads and commands bound for the selected route. */

export type { ThreadFormContext, ThreadReads, RecoveryReads, RotationReads, WriteReviewContext, PauseContext };

export type ThreadsAccess =
    Readonly<{ kind: "allowed"; moderator: Moderator }> | Readonly<{ kind: "refused"; response: UiResponse }>;

/** Whether the caller may manage threads; otherwise the refusal, logged as refusing `what`. */
export async function authorise(
    context: Pick<ThreadsContext, "subredditName" | "authoriseManager">,
    what: string,
): Promise<ThreadsAccess> {
    const check = await context.authoriseManager();
    switch (check.kind) {
        case "allowed":
            return check;
        case "notModerator": {
            const who = check.username === undefined ? "a request with no user" : `u/${check.username}`;
            console.warn(`Refused ${what} to ${who}: not a moderator of r/${context.subredditName}.`);
            return { kind: "refused", response: { showToast: notModeratorToast(context.subredditName) } };
        }
        case "noPermission":
            console.warn(`Refused ${what} to u/${check.moderator.username}: needs the Everything or Posts permission.`);
            return { kind: "refused", response: { showToast: PERMISSION_TOAST } };
    }
}
