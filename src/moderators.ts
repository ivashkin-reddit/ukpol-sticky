import type { SubredditNamePort } from "./platform/index.js";

// Who made a request from Reddit's UI, and whether they moderate the subreddit. Every mod UI route asks this first,
// before it reads anything else.

/** A moderator of the subreddit: their name as Reddit gives it, and their permissions there. */
export interface Moderator {
    readonly username: string;
    readonly permissions: readonly string[];
}

/** A caller who does not moderate the subreddit, or a request with no user. */
export type NotAModerator = Readonly<{ kind: "other"; username: string | undefined }>;

export type Caller = NotAModerator | Readonly<{ kind: "moderator"; moderator: Moderator }>;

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
export async function identifyCaller(context: ModeratorsContext): Promise<Caller> {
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

/** Whether the moderator may change posts through the app: the Everything (`all`) or Posts (`posts`) permission. */
export function canManagePosts(moderator: Moderator): boolean {
    return moderator.permissions.some((permission: string): boolean => permission === "all" || permission === "posts");
}

/** Whether a caller may manage posts and threads through the app; each management route words its own refusal. */
export type ManagerCheck =
    | Readonly<{ kind: "allowed"; moderator: Moderator }>
    | Readonly<{ kind: "noPermission"; moderator: Moderator }>
    | Readonly<{ kind: "notModerator"; username: string | undefined }>;

/**
 * Whether the caller may change posts and threads through the app: a moderator of the subreddit with the Everything or
 * Posts permission. Every management route asks this first, before it reads anything else.
 */
export async function authoriseManager(context: ModeratorsContext): Promise<ManagerCheck> {
    const caller = await identifyCaller(context);
    if (caller.kind !== "moderator") {
        return { kind: "notModerator", username: caller.username };
    }

    return canManagePosts(caller.moderator)
        ? { kind: "allowed", moderator: caller.moderator }
        : { kind: "noPermission", moderator: caller.moderator };
}
