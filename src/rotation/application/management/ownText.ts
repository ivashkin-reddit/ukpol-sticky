import { keptTitle, lastChangeOf } from "../../../changes/index.js";
import type { Change, OwnTextEntry } from "../../../changes/index.js";
import { fingerprint } from "../../../configuration/index.js";
import { failureKind } from "../../../diagnostics/index.js";
import type { ManagedPost, OwnTextRecord, RotationPorts } from "../../ports.js";
import { visibleOwnText } from "../visibleOwnText.js";

// A live post's own text: a moderator's text for one live post, set holding the thread config's lock so it never
// lands mid-rotation, recorded before the post is edited so no refresh can undo it, and kept until the post rotates.

export type OwnTextPorts = Pick<RotationPorts, "now" | "changeHistory" | "livePosts" | "posts" | "threadLocks">;

/** A thread config's live post as the forms show it. */
export interface LivePostView {
    readonly postId: string;
    readonly title: string;
    readonly body: string;
    readonly numberOfComments: number;
    readonly ownText: OwnTextRecord | undefined;
}

export interface OwnTextRequest {
    readonly configName: string;
    /** The live post the form was opened for, as the form carried it: untrusted until checked. */
    readonly postId: string;
    /** The fingerprint of the post's text when the form was opened. */
    readonly expectedFingerprint: string;
    readonly text: string;
    readonly moderator: string;
}

export type OwnTextOutcome =
    | Readonly<{ kind: "busy" }>
    | Readonly<{ kind: "changed"; livePost: LivePostView; lastChange: Change | undefined }>
    | Readonly<{ kind: "failed" }>
    | Readonly<{ kind: "rotated"; livePost: LivePostView | undefined }>
    | Readonly<{ kind: "set"; entry: OwnTextEntry }>
    | Readonly<{ kind: "unchanged" }>;

/** Keep the Reddit post beside the view so a save edits the very post it checked under the lock. */
type PostText = Pick<ManagedPost, "id" | "title" | "body" | "numberOfComments">;
interface TextReader<Post extends PostText> {
    readonly now: RotationPorts["now"];
    readonly livePosts: Pick<RotationPorts["livePosts"], "get" | "getOwnText">;
    readonly posts: Readonly<{ get: (postId: string) => Promise<Post> }>;
}
interface EditablePost<Post extends PostText = ManagedPost> {
    readonly post: Post;
    readonly view: LivePostView;
}

async function readEditablePost<Post extends PostText>(
    configName: string,
    ports: TextReader<Post>,
): Promise<EditablePost<Post> | undefined> {
    const postId = await ports.livePosts.get(configName);
    if (postId === undefined) {
        return undefined;
    }

    const [post, ownText] = await Promise.all([ports.posts.get(postId), ports.livePosts.getOwnText(postId)]);
    const view = {
        postId: post.id,
        title: post.title,
        body: post.body ?? "",
        numberOfComments: post.numberOfComments,
        ownText: visibleOwnText(ownText, new Date(ports.now())),
    };
    return { post, view };
}

/** The thread config's live post, read from Reddit, with its own text; undefined when it has none. */
export async function readLivePost(configName: string, ports: TextReader<PostText>): Promise<LivePostView | undefined> {
    return (await readEditablePost(configName, ports))?.view;
}

/** A refused edit leaves the previous own text in force, so the next refresh still keeps it. */
async function editPost(request: OwnTextRequest, editable: EditablePost, ports: OwnTextPorts): Promise<boolean> {
    const { post, view } = editable;
    try {
        await post.edit({ text: request.text });
        return true;
    } catch (error: unknown) {
        console.error(
            `Reddit refused u/${request.moderator}'s text for live post ${post.id} of thread config ${request.configName}:`,
            failureKind(error),
        );
        // The name can expire while Reddit considers the edit.
        const previous = visibleOwnText(view.ownText, new Date(ports.now()));
        if (previous === undefined) {
            await ports.livePosts.forgetOwnText(post.id);
        } else {
            await ports.livePosts.setOwnText(post.id, previous);
        }

        return false;
    }
}

/** Record before editing, and add to the change history only once Reddit accepts the edit. */
async function writeOwnText(
    request: OwnTextRequest,
    editable: EditablePost,
    ports: OwnTextPorts,
): Promise<OwnTextOutcome> {
    const { view: livePost } = editable;
    const at = new Date(ports.now());
    await ports.livePosts.setOwnText(livePost.postId, {
        configName: request.configName,
        moderator: request.moderator,
        at,
    });
    if (!(await editPost(request, editable, ports))) {
        return { kind: "failed" };
    }

    const entry: OwnTextEntry = {
        kind: "ownText",
        at,
        moderator: request.moderator,
        configName: request.configName,
        post: { id: livePost.postId, title: keptTitle(livePost.title) },
        lengthBefore: livePost.body.length,
        lengthAfter: request.text.length,
    };
    await ports.changeHistory.add(entry);
    console.log(
        `u/${request.moderator} set the text of live post ${livePost.postId} of thread config ${request.configName} (${request.text.length.toLocaleString("en")} characters); refreshes keep it until it rotates.`,
    );
    return { kind: "set", entry };
}

async function setHoldingLock(request: OwnTextRequest, ports: OwnTextPorts): Promise<OwnTextOutcome> {
    const editable = await readEditablePost(request.configName, ports);
    if (editable?.view.postId !== request.postId) {
        return { kind: "rotated", livePost: editable?.view };
    }

    const { view: livePost } = editable;
    // The post shows the text already, as when the same form is delivered twice: nothing to set, whoever set it.
    if (livePost.body === request.text) {
        return { kind: "unchanged" };
    }

    return fingerprint(livePost.body) === request.expectedFingerprint
        ? await writeOwnText(request, editable, ports)
        : {
              kind: "changed",
              livePost,
              lastChange: lastChangeOf(request.configName, await ports.changeHistory.all(), new Date(ports.now())),
          };
}

/**
 * Sets one live post's own text, holding its thread config's lock as a refresh does. The post must still be the
 * thread config's live post and still show the text the form was opened with; otherwise the outcome says what changed,
 * and nothing is written.
 */
export async function setOwnText(request: OwnTextRequest, ports: OwnTextPorts): Promise<OwnTextOutcome> {
    if (!(await ports.threadLocks.tryLock(request.configName))) {
        return { kind: "busy" };
    }

    try {
        return await setHoldingLock(request, ports);
    } finally {
        await ports.threadLocks.unlock(request.configName);
    }
}
