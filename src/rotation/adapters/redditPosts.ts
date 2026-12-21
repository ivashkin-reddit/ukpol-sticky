import { T1 as asCommentId, T3 as asPostId } from "@devvit/web/shared";
import type { T1, T3 } from "@devvit/web/shared";
import type { SubredditNamePort } from "../../platform/index.js";
import type { ManagedComment, ManagedPost, Posts } from "../ports.js";

export type RedditPostsContext = SubredditNamePort &
    Readonly<{
        reddit: Readonly<{
            getCommentById: (id: T1) => Promise<ManagedComment>;
            getPostById: (id: T3) => Promise<ManagedPost>;
            submitPost: (
                options: Readonly<{ subredditName: string; text: string; title: string }>,
            ) => Promise<ManagedPost>;
        }>;
    }>;

// Take a snapshot at read time. Only these named commands may reach the underlying SDK instance.
function commentView(comment: ManagedComment): ManagedComment {
    const { id, authorName, subredditId, removed, createdAt, postId, parentId, body } = comment;
    return {
        id,
        authorName,
        subredditId,
        removed,
        createdAt: new Date(createdAt),
        postId,
        parentId,
        body,
        distinguish: async (makeSticky?: boolean): Promise<void> => {
            await comment.distinguish(makeSticky);
        },
    };
}

function postView(post: ManagedPost): ManagedPost {
    const {
        id,
        authorName,
        subredditId,
        removed,
        createdAt,
        title,
        body,
        permalink,
        numberOfComments,
        locked,
        distinguishedBy,
    } = post;
    return {
        id,
        authorName,
        subredditId,
        removed,
        createdAt: new Date(createdAt),
        title,
        body,
        permalink,
        numberOfComments,
        locked,
        distinguishedBy,
        distinguish: async (): Promise<void> => {
            await post.distinguish();
        },
        edit: async (options: Readonly<{ text: string }>): Promise<void> => {
            await post.edit(options);
        },
        lock: async (): Promise<void> => {
            await post.lock();
        },
        addComment: async (options: Readonly<{ text: string }>): Promise<ManagedComment> =>
            commentView(await post.addComment(options)),
    };
}

/**
 * The subreddit's posts through Devvit's Reddit API. A stored ID that is not a post's (t3_) or comment's (t1_) is
 * rejected before Reddit is called.
 */
export function redditPosts(context: RedditPostsContext): Posts {
    return {
        get: async (postId: string): Promise<ManagedPost> =>
            postView(await context.reddit.getPostById(asPostId(postId))),
        getComment: async (commentId: string): Promise<ManagedComment> =>
            commentView(await context.reddit.getCommentById(asCommentId(commentId))),
        publish: async (post: Readonly<{ title: string; body: string }>): Promise<ManagedPost> =>
            postView(
                await context.reddit.submitPost({
                    title: post.title,
                    text: post.body,
                    subredditName: context.subredditName,
                }),
            ),
    };
}
