import type { Caller } from "./domain/permissions.js";

/** Identity and moderator listing for this request and subreddit only. */
export interface AccessPorts {
    readonly identifyCaller: () => Promise<Caller>;
}
