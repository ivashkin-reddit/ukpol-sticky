import type { PostReader, RotationPorts } from "../../ports.js";

export type LivePostLink = Readonly<{ postId: string; permalink: string }>;
/** The thread config's live post, for opening it: its ID and permalink; undefined when it has none. */
export async function findLivePostLink(
    configName: string,
    ports: Readonly<{ livePosts: Pick<RotationPorts["livePosts"], "get">; posts: PostReader<"id" | "permalink"> }>,
): Promise<LivePostLink | undefined> {
    const postId = await ports.livePosts.get(configName);
    if (postId === undefined) {
        return undefined;
    }

    const post = await ports.posts.get(postId);
    return { postId: post.id, permalink: post.permalink };
}
