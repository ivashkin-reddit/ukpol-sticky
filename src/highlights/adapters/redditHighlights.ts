import { T3 as asPostId } from "@devvit/web/shared";
import type { T3 } from "@devvit/web/shared";
import type { PostRef } from "../../changes/index.js";
import type { SubredditNamePort } from "../../platform/index.js";
import type { HighlightLabel } from "../domain/labels.js";
import type { Highlight, Highlights } from "../ports.js";

// Devvit's label names (HighlightLabelType, which @devvit/web/server re-exports as a type with no runtime value).
type DevvitLabel = "ANNOUNCEMENT" | "EVENT" | "MEGATHREAD" | "SHOW_POST_FLAIR";

const TO_DEVVIT: Readonly<Record<HighlightLabel, DevvitLabel>> = {
    announcement: "ANNOUNCEMENT",
    event: "EVENT",
    megathread: "MEGATHREAD",
};

/** The parts of a Reddit post the highlights read and call. */
export type HighlightablePost = Readonly<{
    id: string;
    title: string;
    subredditName: string;
    highlight: (options?: Readonly<{ highlightLabelType?: DevvitLabel }>) => Promise<void>;
    unhighlight: () => Promise<void>;
}>;

/** The subreddit's highlights as Devvit lists them, and their reordering. */
export type HighlightedSubreddit = Readonly<{
    getHighlightedPosts: () => Promise<readonly Readonly<{ postId: T3; highlightLabel?: DevvitLabel }>[]>;
    reorderHighlightedPosts: (postIds: readonly T3[]) => Promise<void>;
}>;

export type RedditHighlightsContext = SubredditNamePort &
    Readonly<{
        reddit: Readonly<{
            getCurrentSubreddit: () => Promise<HighlightedSubreddit>;
            getPostById: (id: T3) => Promise<HighlightablePost>;
        }>;
    }>;

/** A label Sticky Manager sets; SHOW_POST_FLAIR, which it never sets, reads as none. */
function fromDevvit(label: DevvitLabel | undefined): HighlightLabel | undefined {
    switch (label) {
        case "ANNOUNCEMENT":
            return "announcement";
        case "EVENT":
            return "event";
        case "MEGATHREAD":
            return "megathread";
        case "SHOW_POST_FLAIR":
        case undefined:
            return undefined;
    }
}

/**
 * `read`, run at most once per key while it succeeds; a failed read is forgotten, so the next call asks again. The
 * subreddit and posts it keeps are handles: each highlight call on one still goes to Reddit.
 */
function readOnce<Value>(read: (key: string) => Promise<Value>): (key: string) => Promise<Value> {
    const kept = new Map<string, Promise<Value>>();
    return async (key: string): Promise<Value> => {
        const pending = kept.get(key) ?? read(key);
        kept.set(key, pending);
        try {
            return await pending;
        } catch (error: unknown) {
            if (kept.get(key) === pending) {
                kept.delete(key);
            }

            throw error;
        }
    };
}

/**
 * The subreddit's highlights through Devvit's Reddit API. An ID that is not a post's (t3_) is rejected first. The
 * subreddit, and each post, is read from Reddit once per adapter, which src/composition/index.ts builds for each request or
 * job: a pin otherwise read the subreddit up to four times, about 100 ms each.
 */
export function redditHighlights(context: RedditHighlightsContext): Highlights {
    const subreddit = readOnce(async (): Promise<HighlightedSubreddit> => await context.reddit.getCurrentSubreddit());
    const post = readOnce(
        async (postId: string): Promise<HighlightablePost> => await context.reddit.getPostById(asPostId(postId)),
    );
    const current = async (): Promise<HighlightedSubreddit> => await subreddit(context.subredditName);
    return {
        list: async (): Promise<readonly Highlight[]> =>
            (await (await current()).getHighlightedPosts()).map(
                (entry: Readonly<{ postId: T3; highlightLabel?: DevvitLabel }>): Highlight => ({
                    postId: entry.postId,
                    label: fromDevvit(entry.highlightLabel),
                }),
            ),
        pin: async (postId: string, label: HighlightLabel | undefined): Promise<void> => {
            await (await post(postId)).highlight(label === undefined ? {} : { highlightLabelType: TO_DEVVIT[label] });
        },
        unpin: async (postId: string): Promise<void> => {
            await (await post(postId)).unhighlight();
        },
        reorder: async (postIds: readonly string[]): Promise<void> => {
            await (await current()).reorderHighlightedPosts(postIds.map((id: string): T3 => asPostId(id)));
        },
        readPost: async (postId: string): Promise<PostRef | undefined> => {
            const read = await post(postId);
            return read.subredditName.toLowerCase() === context.subredditName.toLowerCase()
                ? { id: read.id, title: read.title }
                : undefined;
        },
    };
}
