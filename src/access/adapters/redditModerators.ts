import type { SubredditNamePort } from "../../platform/index.js";
import type { Caller } from "../domain/permissions.js";
import type { AccessPorts } from "../ports.js";
/** One entry of the subreddit's moderator listing. */
export type ModeratorEntry = Readonly<{
    id: string;
    username: string;
    moderatorInfo: Readonly<{ modPermissions: readonly string[] }>;
}>;

export type ModeratorsContext = SubredditNamePort &
    Readonly<{
        /** The ID of the user making the request, from Reddit's request context; undefined when no one is logged in. */
        userId: string | undefined;
        reddit: Readonly<{
            getCurrentUsername: () => Promise<string | undefined>;
            getModerators: (
                options: Readonly<{ subredditName: string }>,
            ) => Readonly<{ all: () => Promise<readonly ModeratorEntry[]> }>;
        }>;
    }>;

/** The caller's name as Reddit gives it, for a refusal's log line; undefined when Reddit gives none. */
async function nameOf(context: ModeratorsContext): Promise<string | undefined> {
    const username = await context.reddit.getCurrentUsername();
    return username === "" ? undefined : username;
}

/**
 * Who made the request, and whether they moderate the subreddit: the entry in the subreddit's moderator listing whose
 * ID is the request's user ID. Any moderator counts, one with no permissions included. getModPermissionsForSubreddit
 * cannot tell such a moderator from a user who is not one, as it gives both no permissions. The listing is read whole:
 * filtering it to the caller would need their name first, another call to Reddit (about 100 ms) on every request. A
 * caller who is not a moderator is named only for the refusal's log line.
 */
async function identifyCaller(context: ModeratorsContext): Promise<Caller> {
    const { userId } = context;
    if (userId === undefined || userId === "") {
        return { kind: "other", username: undefined };
    }

    const entries = await context.reddit.getModerators({ subredditName: context.subredditName }).all();
    const entry = entries.find((candidate: ModeratorEntry): boolean => candidate.id === userId);
    return entry === undefined
        ? { kind: "other", username: await nameOf(context) }
        : {
              kind: "moderator",
              moderator: { username: entry.username, permissions: entry.moderatorInfo.modPermissions },
          };
}

export function redditModerators(context: ModeratorsContext): AccessPorts {
    return { identifyCaller: async (): Promise<Caller> => await identifyCaller(context) };
}
