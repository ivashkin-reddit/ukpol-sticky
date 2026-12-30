import { canManagePosts } from "../domain/permissions.js";
import type { ManagerCheck } from "../domain/permissions.js";
import type { AccessPorts } from "../ports.js";
/**
 * Whether the caller may change posts and threads through the app: a moderator of the subreddit with the Everything or
 * Posts permission. Every management route asks this first, before it reads anything else.
 */
export async function authoriseManager(ports: AccessPorts): Promise<ManagerCheck> {
    const caller = await ports.identifyCaller();
    if (caller.kind !== "moderator") {
        return { kind: "notModerator", username: caller.username };
    }

    return canManagePosts(caller.moderator)
        ? { kind: "allowed", moderator: caller.moderator }
        : { kind: "noPermission", moderator: caller.moderator };
}
