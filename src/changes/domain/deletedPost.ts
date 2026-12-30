import type { Change, RecordedPost } from "./changeRules.js";

export function referencedPostIds(change: Change): readonly string[] {
    switch (change.kind) {
        case "pin":
            return change.unpinned === undefined ? [change.post.id] : [change.post.id, change.unpinned.id];
        case "ownText":
            return [change.post.id];
        case "rotation":
            return [change.published.id, change.retired.id];
        case "move":
        case "replace":
        case "thread":
            return [];
    }
}

/** An older pin may lack a thread name even though another action identifies that exact post. */
export function recordedThreadName(change: Change, postId: string): string | undefined {
    switch (change.kind) {
        case "pin":
            if (change.post.id === postId) {
                return change.post.configName;
            }
            return change.unpinned?.id === postId ? change.unpinned.configName : undefined;
        case "ownText":
            return change.post.id === postId ? change.configName : undefined;
        case "rotation":
            return change.published.id === postId || change.retired.id === postId ? change.configName : undefined;
        case "move":
        case "replace":
        case "thread":
            return undefined;
    }
}

function withoutTitle(post: RecordedPost, postId: string, liveName?: string): RecordedPost {
    if (post.id !== postId || !("title" in post)) {
        return post;
    }
    const configName = post.configName ?? liveName;
    return configName === undefined ? { id: postId, deleted: true } : { id: postId, deleted: true, configName };
}

/** Return only changes that need replacing, leaving unrelated records untouched. */
export function withoutPostTitle(change: Change, postId: string, liveName?: string): Change | undefined {
    switch (change.kind) {
        case "pin": {
            const post = withoutTitle(change.post, postId, liveName);
            const unpinned =
                change.unpinned === undefined ? undefined : withoutTitle(change.unpinned, postId, liveName);
            return post === change.post && unpinned === change.unpinned ? undefined : { ...change, post, unpinned };
        }
        case "ownText": {
            const post = withoutTitle(change.post, postId);
            return post === change.post ? undefined : { ...change, post };
        }
        case "rotation": {
            const retired = withoutTitle(change.retired, postId);
            const published = withoutTitle(change.published, postId);
            return retired === change.retired && published === change.published
                ? undefined
                : { ...change, retired, published };
        }
        case "move":
        case "replace":
        case "thread":
            return undefined;
    }
}
