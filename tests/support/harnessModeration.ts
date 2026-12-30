import { redis } from "@devvit/web/server";
import type { T1 } from "@devvit/web/shared";
import type { ManagedComment, ManagedPost } from "../../src/rotation/ports.js";
import { TEST_APP_SLUG, TEST_SUBREDDIT_ID } from "./harnessIdentity.js";

// Stand-ins for the moderation calls Devvit's test harness does not implement: locking a post, distinguishing a post
// or a comment, and adding a comment (each throws "not implemented", as probed on 2026-12-09). What they do is kept in
// the harness's Redis, which is fresh for each test, so a post read again shows it, as Reddit's would: its lock, who
// distinguished it, and its comments, counted in its number of comments.

const POST_STATE_PREFIX = "HarnessPostState:";
const COMMENTS_KEY = "HarnessComments";
const FAIL_NEXT_LOCK_KEY = "HarnessFailNextLock";
const COMMENT_ID_PREFIX = "t1_harness";
// Comment IDs are numbered in the order added, zero-padded so they sort in that order.
const COMMENT_ID_DIGITS = 4;

/** A comment as the harness keeps it. */
export interface HarnessComment {
    readonly id: string;
    readonly postId: string;
    readonly text: string;
    readonly distinguished: boolean;
    readonly sticky: boolean;
}

// Store creation metadata with the note. Re-reading it hours later must not change its verification window.
interface StoredComment extends HarnessComment {
    readonly authorName: string;
    readonly createdAt: number;
}

function isHarnessComment(value: unknown): value is StoredComment {
    return (
        typeof value === "object" &&
        value !== null &&
        "authorName" in value &&
        typeof value.authorName === "string" &&
        "createdAt" in value &&
        typeof value.createdAt === "number" &&
        "id" in value &&
        typeof value.id === "string" &&
        "postId" in value &&
        typeof value.postId === "string" &&
        "text" in value &&
        typeof value.text === "string" &&
        "distinguished" in value &&
        typeof value.distinguished === "boolean" &&
        "sticky" in value &&
        typeof value.sticky === "boolean"
    );
}

async function readComments(): Promise<readonly StoredComment[]> {
    const stored = await redis.hGetAll(COMMENTS_KEY);
    return Object.values(stored)
        .map((value: string): unknown => JSON.parse(value))
        .filter(isHarnessComment)
        .toSorted((first: HarnessComment, second: HarnessComment): number => first.id.localeCompare(second.id));
}

async function saveComment(comment: StoredComment): Promise<void> {
    await redis.hSet(COMMENTS_KEY, { [comment.id]: JSON.stringify(comment) });
}

/** The harness comments on `postId`, in the order they were added. */
export async function readHarnessComments(postId: string): Promise<readonly HarnessComment[]> {
    return (await readComments())
        .filter((comment: HarnessComment): boolean => comment.postId === postId)
        .map(({ id, text, sticky, distinguished }: StoredComment): HarnessComment => ({
            id,
            postId,
            text,
            sticky,
            distinguished,
        }));
}

function managedComment(comment: StoredComment): ManagedComment {
    return {
        id: comment.id,
        body: comment.text,
        parentId: comment.postId,
        postId: comment.postId,
        createdAt: new Date(comment.createdAt),
        removed: false,
        authorName: comment.authorName,
        subredditId: TEST_SUBREDDIT_ID,
        distinguish: async (makeSticky?: boolean): Promise<void> => {
            await saveComment({ ...comment, distinguished: true, sticky: makeSticky === true });
        },
    };
}

/** A harness comment by its ID, as Reddit's getCommentById gives it; throws for one never added, as Reddit does. */
export async function harnessComment(id: T1): Promise<ManagedComment> {
    const comment = (await readComments()).find((candidate: HarnessComment): boolean => candidate.id === id);
    if (comment === undefined) {
        throw new Error(`Comment ${id} was not found.`);
    }

    return managedComment(comment);
}

/** Adds a comment to `postId`, as a user's would be: it counts in the post's number of comments. */
export async function addHarnessComment(postId: string, text: string, authorName = "reader"): Promise<ManagedComment> {
    const count = (await readComments()).length + 1;
    const comment: StoredComment = {
        authorName,
        createdAt: Date.now(),
        id: `${COMMENT_ID_PREFIX}${String(count).padStart(COMMENT_ID_DIGITS, "0")}`,
        postId,
        text,
        distinguished: false,
        sticky: false,
    };
    await saveComment(comment);
    return managedComment(comment);
}

/** Makes the next lock fail, as Reddit's may, once. */
export async function failNextLock(): Promise<void> {
    await redis.set(FAIL_NEXT_LOCK_KEY, "true");
}

/** Locks the post, unless a failure was asked for: then it fails, once. */
async function lockPost(key: string): Promise<void> {
    if ((await redis.get(FAIL_NEXT_LOCK_KEY)) !== undefined) {
        await redis.del(FAIL_NEXT_LOCK_KEY);
        throw new Error("Reddit refused the lock.");
    }

    await redis.hSet(key, { locked: "true" });
}

/** Whether the harness locked the post, and who distinguished it. */
export interface HarnessPostState {
    readonly locked: boolean;
    readonly distinguishedBy: string | undefined;
}

/** What the harness's moderation stand-ins did to the post. */
export async function readHarnessPostState(postId: string): Promise<HarnessPostState> {
    const stored = await redis.hGetAll(`${POST_STATE_PREFIX}${postId}`);
    return { locked: stored["locked"] === "true", distinguishedBy: stored["distinguishedBy"] };
}

/**
 * `post` with the moderation calls the harness does not implement kept in its Redis: its lock and distinguishing read
 * as they were left, and its comments added there.
 */
export async function withModeration<Post extends ManagedPost>(post: Post): Promise<Post> {
    const state = await readHarnessPostState(post.id);
    const comments = await readHarnessComments(post.id);
    const key = `${POST_STATE_PREFIX}${post.id}`;
    Object.defineProperty(post, "locked", { value: state.locked, configurable: true });
    Object.defineProperty(post, "distinguishedBy", { value: state.distinguishedBy, configurable: true });
    Object.defineProperty(post, "numberOfComments", {
        value: post.numberOfComments + comments.length,
        configurable: true,
    });
    return Object.assign(post, {
        lock: async (): Promise<void> => {
            await lockPost(key);
        },
        distinguish: async (): Promise<void> => {
            await redis.hSet(key, { distinguishedBy: "moderator" });
        },
        addComment: async (options: Readonly<{ text: string }>): Promise<ManagedComment> =>
            await addHarnessComment(post.id, options.text, TEST_APP_SLUG),
    });
}
