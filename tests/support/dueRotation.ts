import type { ThreadConfig } from "../../src/configuration/index.js";
import type { ManagedComment, ManagedPost } from "../../src/rotation/ports.js";
import { unlabelled } from "./fakeHighlights.js";
import { createFakePost } from "./fakePosts.js";
import type { FakePost } from "./fakePosts.js";
import type { FakeRotationPorts } from "./fakeRotationPorts.js";
import { createStoredRotationPorts } from "./storedLivePosts.js";
import type { LivePostStore } from "./storedLivePosts.js";

const COMMENT_CAP = 100;
export const DUE_THREAD_NAME = "mt";
const CONFIG: ThreadConfig = {
    name: DUE_THREAD_NAME,
    enabled: true,
    title: "Megathread",
    maxComments: COMMENT_CAP,
    body: "Body",
    sticky: true,
    endNote: "Moved on",
    lockOnRefresh: true,
};
export const STEP_FAILURE = new Error("Reddit is down");

interface Rotation {
    readonly fakes: FakeRotationPorts;
    readonly oldPost: FakePost;
    /** Posts published successfully, in order. */
    readonly published: FakePost[];
    readonly store: LivePostStore;
    /** Makes the first post published fail to be distinguished once. */
    readonly failFirstDistinguish: () => void;
}

/**
 * A thread config whose live post t3_old is at its comment cap and pinned in slot 2, below t3_other, over stores that
 * keep what is written to them. Its replacement is pinned first by Reddit, then moved into slot 2 by a reorder.
 */
export function threadDueForRotation(): Rotation {
    const { fakes, store } = createStoredRotationPorts(
        [CONFIG],
        { [CONFIG.name]: "t3_old" },
        unlabelled("t3_other", "t3_old"),
    );
    const oldPost = createFakePost({
        body: "Body",
        createdAt: new Date("2026-04-21T09:00:00Z"),
        id: "t3_old",
        numberOfComments: COMMENT_CAP,
    });
    const published: FakePost[] = [];
    const postsById = new Map<string, FakePost>([[oldPost.post.id, oldPost]]);
    fakes.posts.get.mockImplementation(async (postId: string): Promise<ManagedPost> => {
        const post = postsById.get(postId)?.post;
        return await (post === undefined ? Promise.reject(new Error(`no post ${postId}`)) : Promise.resolve(post));
    });
    fakes.posts.getComment.mockImplementation(async (commentId: string): Promise<ManagedComment> => {
        const comment = oldPost.comment.id === commentId ? oldPost.comment : undefined;
        return await (comment === undefined
            ? Promise.reject(new Error(`no comment ${commentId}`))
            : Promise.resolve(comment));
    });
    const publish = async (): Promise<ManagedPost> => {
        const post = createFakePost({
            title: "Megathread",
            body: "Body",
            createdAt: new Date(),
            id: `t3_new${String(published.length + 1)}`,
            numberOfComments: 0,
        });
        published.push(post);
        postsById.set(post.post.id, post);
        return await Promise.resolve(post.post);
    };
    fakes.posts.publish.mockImplementation(publish);
    const failFirstDistinguish = (): void => {
        fakes.posts.publish.mockImplementationOnce(async (): Promise<ManagedPost> => {
            const post = await publish();
            published[0]?.distinguish.mockRejectedValueOnce(STEP_FAILURE);
            return post;
        });
    };
    return { fakes, oldPost, published, store, failFirstDistinguish };
}
