/** A moderator of the subreddit: their name as Reddit gives it, and their permissions there. */
export interface Moderator {
    readonly username: string;
    readonly permissions: readonly string[];
}

/** A caller who does not moderate the subreddit, or a request with no user. */
export type NotAModerator = Readonly<{ kind: "other"; username: string | undefined }>;

export type Caller = NotAModerator | Readonly<{ kind: "moderator"; moderator: Moderator }>;

/** Whether the moderator may change posts through the app: the Everything (`all`) or Posts (`posts`) permission. */
export function canManagePosts(moderator: Moderator): boolean {
    return moderator.permissions.some((permission: string): boolean => permission === "all" || permission === "posts");
}

/** Whether a caller may manage posts and threads through the app; each management route words its own refusal. */
export type ManagerCheck =
    | Readonly<{ kind: "allowed"; moderator: Moderator }>
    | Readonly<{ kind: "noPermission"; moderator: Moderator }>
    | Readonly<{ kind: "notModerator"; username: string | undefined }>;
