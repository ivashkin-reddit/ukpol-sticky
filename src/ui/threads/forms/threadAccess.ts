import type { UiResponse } from "@devvit/web/shared";
import { authoriseManager } from "../../../access/index.js";
import type { Moderator } from "../../../access/index.js";
import type { ManagementContext, ModeratorsContext } from "../../../composition/index.js";
import { accessPorts } from "../../../composition/index.js";
import { notModeratorToast, PERMISSION_TOAST } from "../fields/threadText.js";

// Who may manage threads. Every threads route asks first, before it reads anything else: a moderator of the
// subreddit with the Everything or Posts permission.

/** What the threads menu and forms use: the change path's and rotation's adapters, and who is asking. */
export type ThreadsContext = ManagementContext & ModeratorsContext & Readonly<{ appSlug: string }>;

export type ThreadsAccess =
    Readonly<{ kind: "allowed"; moderator: Moderator }> | Readonly<{ kind: "refused"; response: UiResponse }>;

/** Whether the caller may manage threads; otherwise the refusal, logged as refusing `what`. */
export async function authorise(context: ThreadsContext, what: string): Promise<ThreadsAccess> {
    const check = await authoriseManager(accessPorts(context));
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
