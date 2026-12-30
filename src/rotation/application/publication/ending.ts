import { describeEndingReason } from "../../../changes/index.js";
import type { EndingReason } from "../../../changes/index.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { unpinPost } from "../../../highlights/index.js";
import type { HighlightSession } from "../../../highlights/index.js";
import type { Ending, ManagedComment, ManagedPost, RotationPorts } from "../../ports.js";
import { noteOnce } from "./redditWrite.js";

// An ending: a managed thread's live post retired with no replacement. Recorded first, so a refresh after a failure
// finishes it without repeating a step (AGENTS.md, "Rotations finish after failures").

export type EndingPorts = HighlightSession &
    Pick<RotationPorts, "journal" | "now" | "nextAttempt" | "highlights" | "livePosts" | "posts">;

/** What an ending Sticky Manager makes on its own uses: the ending's ports, and the change path to store it. */
export type OwnEndingPorts = EndingPorts & Pick<RotationPorts, "threadConfigChanges">;

interface EndingContext {
    readonly configName: string;
    readonly ending: Ending;
    readonly ports: EndingPorts;
}

/** The final note's comment: the one the ending records, or a new one, recorded before it is distinguished. */
async function getFinalNote(post: ManagedPost, context: EndingContext): Promise<ManagedComment> {
    const { configName, ending, ports } = context;
    return await noteOnce(
        {
            name: configName,
            kind: "finalNote",
            post,
            text: ending.finalNote,
            recorded: ending.finalNoteId,
            save: async (id: string): Promise<void> => {
                await ports.livePosts.saveEnding(configName, { ...ending, finalNoteId: id });
            },
        },
        ports,
    );
}

/** Gives the post its final note, distinguished and pinned, if the ending has one; what it did, for the log. */
async function addFinalNote(post: ManagedPost, context: EndingContext): Promise<readonly string[]> {
    if (context.ending.finalNote === "") {
        return [];
    }

    const note = await getFinalNote(post, context);
    await note.distinguish(true);
    return [`final note ${note.id}`];
}

/** Unpins the post wherever it sits, and locks it unless Reddit shows it locked; what it did, for the log. */
async function unpinAndLock(post: ManagedPost, ports: EndingPorts): Promise<readonly string[]> {
    const slot = await unpinPost(post.id, ports.highlights, ports);
    if (!post.locked) {
        await post.lock();
    }

    return [...(slot === undefined ? [] : [`unpinned from slot ${String(slot)}`]), "locked"];
}

/**
 * Forgets the ended post's comment cap and own text, and the ending; and the thread config's live post with them,
 * unless another post is live by now, which is kept: the ending retired only the post it names.
 */
async function forgetEndedPost(configName: string, postId: string, ports: EndingPorts): Promise<void> {
    const livePostId = await ports.livePosts.get(configName);
    if (livePostId === undefined || livePostId === postId) {
        await ports.livePosts.forget([configName], [postId]);
        return;
    }

    console.warn(
        `Thread config ${configName}'s live post is now ${livePostId}, not the ended post ${postId}, so it is kept.`,
    );
    await ports.livePosts.forgetEnding(configName);
    await ports.livePosts.forgetOwnText(postId);
    await ports.livePosts.forgetCommentCap(postId);
}

/**
 * Finishes a recorded ending: the final note, the unpin and the lock, each checked against what Reddit shows or the
 * record holds; then the ended post's records and the ending are forgotten, and the thread config's live post while it
 * is still that post.
 */
async function finishEnding(context: EndingContext): Promise<void> {
    const { configName, ending, ports } = context;
    const post = await ports.posts.get(ending.postId);
    const steps = [...(await addFinalNote(post, context)), ...(await unpinAndLock(post, ports))];
    await forgetEndedPost(configName, post.id, ports);
    console.log(`Ended live post ${post.id} of thread config ${configName}: ${steps.join(", ")}.`);
}

/** Records a new ending of the thread config's live post, with the final note as it stands, and runs it. */
async function startEnding(config: ThreadConfig, why: string, ports: EndingPorts): Promise<"ended" | "nothing"> {
    const postId = await ports.livePosts.get(config.name);
    if (postId === undefined) {
        return "nothing";
    }

    const ending: Ending = { postId, finalNote: config.finalNote ?? "" };
    await ports.livePosts.saveEnding(config.name, ending);
    console.log(`Ending thread config ${config.name}: live post ${postId}, ${why}.`);
    await finishEnding({ configName: config.name, ending, ports });
    return "ended";
}

/**
 * Finishes the thread config's recorded ending, holding its lock (the caller's), if a failure left one unfinished,
 * whatever has happened to the thread since: still ended, started again, paused or deleted. Each step is checked
 * against what Reddit shows or the record holds, so none is repeated. True if there was one.
 */
export async function finishRecordedEnding(configName: string, ports: EndingPorts): Promise<boolean> {
    const recorded = (await ports.livePosts.endings())[configName];
    if (recorded === undefined) {
        return false;
    }

    console.log(`Finishing the ending of thread config ${configName}'s live post ${recorded.postId}.`);
    await finishEnding({ configName, ending: recorded, ports });
    return true;
}

/**
 * Ends the thread config's live post, holding its lock (the caller's): finishes the ending a failure left unfinished,
 * or records a new one, with the final note as it stands, and runs it. `why` ends the log line, as "because u/mod ended
 * it now". "nothing" when it has no live post and no unfinished ending.
 */
export async function endLivePost(config: ThreadConfig, why: string, ports: EndingPorts): Promise<"ended" | "nothing"> {
    return (await finishRecordedEnding(config.name, ports)) ? "ended" : await startEnding(config, why, ports);
}

/**
 * Ends a sunset or one-off thread that came due, as Sticky Manager's change: stores the thread config as ended through
 * the change path, against the version this refresh read, then ends its live post in the same pass. Another
 * moderator's change since leaves the ending to the refresh that change asked for; a change path that cannot answer
 * fails the refresh, which is retried.
 */
export async function endOnItsOwn(
    config: ThreadConfig,
    reason: EndingReason,
    ports: OwnEndingPorts,
): Promise<"ended" | "left"> {
    const outcome = await ports.threadConfigChanges({
        change: { kind: "end", configName: config.name, finalNote: config.finalNote ?? "", endedBecause: reason },
        expected: { kind: "thread", configName: config.name, fingerprint: fingerprint(config) },
        moderator: undefined,
        dropOwnText: false,
    });
    switch (outcome.kind) {
        case "saved":
        case "repeated":
        case "unchanged":
            await endLivePost(config, `because ${describeEndingReason(reason)}`, ports);
            return "ended";
        case "conflict":
        case "stale":
            console.log(
                `Left the ending of thread config ${config.name} to the refresh its latest change asked for: it changed since this refresh read it.`,
            );
            return "left";
        case "busy":
        case "refused":
        case "unreadable":
            throw new Error(
                `Could not store thread config ${config.name} as ended: the change path answered ${outcome.kind}.`,
            );
    }
}
