import { vi } from "vitest";
import type { Mock } from "vitest";
import type { HighlightablePost } from "../../src/highlights/adapters/redditHighlights.js";
import type { ManagedComment, ManagedPost, Posts } from "../../src/rotation/ports.js";

/** A Reddit post as both rotation and the highlights adapter read it. */
export type FakeRedditPost = HighlightablePost & ManagedPost;

export interface FakePost {
    readonly post: FakeRedditPost;
    /** The comment addComment resolves to: the post's end note, once added. */
    readonly comment: ManagedComment;
    readonly addComment: Mock<ManagedPost["addComment"]>;
    readonly commentDistinguish: Mock<ManagedComment["distinguish"]>;
    readonly distinguish: Mock<ManagedPost["distinguish"]>;
    readonly edit: Mock<ManagedPost["edit"]>;
    readonly lock: Mock<ManagedPost["lock"]>;
    readonly highlight: Mock<HighlightablePost["highlight"]>;
    readonly unhighlight: Mock<HighlightablePost["unhighlight"]>;
}

export type FakePostFields = Readonly<Pick<ManagedPost, "body" | "createdAt" | "id" | "numberOfComments">> &
    Readonly<Partial<Pick<FakeRedditPost, "distinguishedBy" | "locked" | "permalink" | "subredditName" | "title">>>;

interface ModerationState {
    distinguishedBy: string | undefined;
    locked: boolean;
}

type ModerationActions = Pick<FakePost, "distinguish" | "lock">;

/** A post's moderation state, and mocks of the actions that change it when they succeed, as on Reddit. */
function createModeration(
    fields: FakePostFields,
): Readonly<{ actions: ModerationActions; read: () => Readonly<ModerationState> }> {
    const state: ModerationState = {
        distinguishedBy: fields.distinguishedBy,
        locked: fields.locked ?? false,
    };
    const changing =
        (change: () => void): (() => Promise<void>) =>
        async (): Promise<void> => {
            change();
            await Promise.resolve();
        };
    const actions: ModerationActions = {
        distinguish: vi.fn<ManagedPost["distinguish"]>().mockImplementation(
            changing((): void => {
                state.distinguishedBy = "moderator";
            }),
        ),
        lock: vi.fn<ManagedPost["lock"]>().mockImplementation(
            changing((): void => {
                state.locked = true;
            }),
        ),
    };
    return { actions, read: (): Readonly<ModerationState> => state };
}

/**
 * A Reddit post whose actions are typed mocks. Distinguishing and locking it change what it then reads as, as on
 * Reddit; a comment added to it resolves to `comment`, whose distinguish is its own mock. Its highlight calls are mocks
 * that change nothing: rotation pins through the Highlights port, faked on its own. Its title and permalink default to
 * ones derived from its ID, and its subreddit to testsub.
 */
export function createFakePost(fields: FakePostFields): FakePost {
    const moderation = createModeration(fields);
    const commentDistinguish = vi.fn<ManagedComment["distinguish"]>().mockResolvedValue(undefined);
    const metadata = { authorName: "ukpol-sticky", subredditId: "t5_testsub", removed: false };
    const comment: ManagedComment = {
        ...metadata,
        body: "Moved on",
        parentId: fields.id,
        postId: fields.id,
        createdAt: new Date(),
        id: `t1_${fields.id.replace("t3_", "")}`,
        distinguish: commentDistinguish,
    };
    const addComment = vi.fn<ManagedPost["addComment"]>().mockResolvedValue(comment);
    const edit = vi.fn<ManagedPost["edit"]>().mockResolvedValue(undefined);
    const highlight = vi.fn<HighlightablePost["highlight"]>().mockResolvedValue(undefined);
    const unhighlight = vi.fn<HighlightablePost["unhighlight"]>().mockResolvedValue(undefined);

    return {
        post: {
            ...metadata,
            body: fields.body,
            createdAt: fields.createdAt,
            id: fields.id,
            numberOfComments: fields.numberOfComments,
            permalink: fields.permalink ?? `/r/testsub/comments/${fields.id.replace("t3_", "")}/`,
            title: fields.title ?? `Post ${fields.id}`,
            subredditName: fields.subredditName ?? "testsub",
            get distinguishedBy(): string | undefined {
                return moderation.read().distinguishedBy;
            },
            get locked(): boolean {
                return moderation.read().locked;
            },
            addComment,
            edit,
            highlight,
            unhighlight,
            ...moderation.actions,
        },
        comment,
        addComment,
        commentDistinguish,
        edit,
        highlight,
        unhighlight,
        ...moderation.actions,
    };
}

/** A posts.get that finds each of `posts` by its ID, and rejects any other ID as Reddit does a missing post. */
export function findingPostsById(posts: readonly ManagedPost[]): Posts["get"] {
    const byId = new Map(posts.map((post: ManagedPost): [string, ManagedPost] => [post.id, post]));
    return async (postId: string): Promise<ManagedPost> => {
        const post = byId.get(postId);
        return await (post === undefined ? Promise.reject(new Error(`no post ${postId}`)) : Promise.resolve(post));
    };
}
