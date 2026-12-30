import { fingerprint, getPin, lifecycleOf, publicationTitle, renderEndNote } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { slotOf, unpinPost } from "../../../highlights/index.js";
import type { Highlight } from "../../../highlights/index.js";
import { rotationSlot } from "../../domain/pinRules.js";
import { findDueAction } from "../../domain/rotationRules.js";
import type { RotationReason } from "../../domain/rotationRules.js";
import type { Handover, ManagedComment, ManagedPost, RotationPorts } from "../../ports.js";
import { triggersOf } from "../triggers.js";
import { endLivePost, endOnItsOwn, finishRecordedEnding } from "./ending.js";
import { applyPinChange, placeLivePost } from "./livePostPins.js";
import { finishRecheck, guardPublication } from "./publicationWindow.js";
import type { GuardPorts } from "./publicationWindow.js";
import { CancelledPublication, noteOnce, keepPost, postWrite, resumePost, submitOnce } from "./redditWrite.js";

/** What a refresh did for one thread config. */
export type ThreadOutcome =
    "held" | "ended" | "published" | "resumed" | "rotated" | "skipped" | "unchanged" | "updated";

export type PublishPorts = GuardPorts &
    Pick<
        RotationPorts,
        | "threadConfigs"
        | "nextAttempt"
        | "appliedThreadConfigs"
        | "highlights"
        | "livePosts"
        | "posts"
        | "threadConfigChanges"
    >;

/** Keeps a live post's comment cap for the comment trigger; a thread without one has none kept. */
async function keepCommentCap(postId: string, config: ThreadConfig, ports: PublishPorts): Promise<void> {
    await (config.maxComments == null
        ? ports.livePosts.forgetCommentCap(postId)
        : ports.livePosts.storeCommentCap(postId, config.maxComments));
}

/** One thread config's handover, and the ports that finishing it uses. */
interface HandoverContext {
    readonly config: ThreadConfig;
    readonly handover: Handover;
    readonly ports: PublishPorts;
}

async function releaseOldPin({ config, handover, ports }: HandoverContext): Promise<void> {
    // The replacement and its intended slot are durable. Retry an interrupted transfer by ID.
    if (handover.oldPostId !== undefined) {
        const released = await unpinPost(handover.oldPostId, ports.highlights);
        if (released !== undefined) {
            console.log(
                `Unpinned retiring live post ${handover.oldPostId} of thread config ${config.name} from slot ${String(released)}.`,
            );
        }
    }
}

/**
 * Distinguishes the new live post unless Reddit shows it done, and pins it in the handover's slot (for a handover
 * recorded before handovers kept a slot, the slot its thread config gives). Returns the new post as Reddit shows it.
 */
async function establishNewPost({ config, handover, ports }: HandoverContext): Promise<ManagedPost> {
    const post = await ports.posts.get(handover.newPostId);
    if (post.distinguishedBy === undefined) {
        await post.distinguish();
    }

    await releaseOldPin({ config, handover, ports });

    const slot = handover.slot ?? rotationSlot(getPin(config), undefined);
    if (slot !== undefined) {
        await placeLivePost({ config, post, slot }, ports);
    }

    await keepCommentCap(post.id, config, ports);
    return post;
}

/** The old post's end note: the one recorded in the handover, or a new one, recorded before it is distinguished. */
async function getEndNote(post: ManagedPost, endNote: string, context: HandoverContext): Promise<ManagedComment> {
    const { config, handover, ports } = context;
    return await noteOnce(
        {
            name: config.name,
            kind: "endNote",
            post,
            text: endNote,
            recorded: handover.endNoteId,
            save: async (id: string): Promise<void> => {
                await ports.livePosts.saveHandover(config.name, { ...handover, endNoteId: id });
            },
        },
        ports,
    );
}

/**
 * Gives the old post its end note, linking `newPost` where it asks, and its lock, as its thread config asks, and
 * forgets its comment cap and own text.
 */
async function retireOldPost(postId: string, newPost: ManagedPost, context: HandoverContext): Promise<void> {
    const { config, ports } = context;
    const post = await ports.posts.get(postId);
    if (context.handover.noteDeleted !== true && config.endNote != null && config.endNote !== "") {
        const endNote = await getEndNote(post, renderEndNote(config.endNote, newPost), context);
        await endNote.distinguish(true);
    }

    if (config.lockOnRefresh === true && !post.locked) {
        await post.lock();
    }

    // Only a live post's comment cap starts a rotation; a retired post's would cost a lookup per comment.
    await ports.livePosts.forgetCommentCap(post.id);
    // Own text belongs to the post it was set on; the new live post takes the thread config's body.
    await ports.livePosts.forgetOwnText(post.id);
    console.log(`Retired live post ${post.id} of thread config ${config.name}.`);
}

/**
 * Finishes a handover: records the new post as live, distinguishes and pins it, retires the old post, then
 * forgets the handover. Each step checks what Reddit shows, or what the handover records, before acting, so finishing
 * again after a failure repeats none of them; the handover stays recorded until all of them are done.
 */
async function finishHandover(context: HandoverContext): Promise<void> {
    const { config, handover, ports } = context;
    // Again on a retry, in case the rotation stopped between recording the handover and the live post.
    await ports.livePosts.set(config.name, handover.newPostId);
    const newPost = await establishNewPost(context);
    if (handover.oldPostId !== undefined) {
        await retireOldPost(handover.oldPostId, newPost, context);
    }

    await ports.livePosts.forgetHandover(config.name);
}

/** Publish and record the new ID and slot before releasing the old pin. */
async function publishReplacement(
    previousPost: ManagedPost | undefined,
    config: ThreadConfig,
    ports: PublishPorts & Readonly<{ manual?: boolean }>,
): Promise<void> {
    const title = publicationTitle(config.title, new Date(ports.now()));
    const oldSlot =
        previousPost === undefined
            ? undefined
            : slotOf(
                  (await ports.highlights.list()).map((entry: Highlight): string => entry.postId),
                  previousPost.id,
              );
    const attempt = postWrite(previousPost?.id, rotationSlot(getPin(config), oldSlot), {
        config,
        manual: ports.manual === true,
    });
    const { write, entity } = await submitOnce(
        {
            name: config.name,
            check: async (): Promise<void> => {
                const current = (await ports.threadConfigs()).find(
                    (item: ThreadConfig): boolean => item.name === config.name,
                );
                if (fingerprint(current) !== attempt.version || current?.enabled !== true) {
                    throw new CancelledPublication("The thread changed before publication.");
                }
            },
            details: { ...attempt, content: fingerprint([title, config.body]) },
        },
        async (): Promise<ManagedPost> => await ports.posts.publish({ title, body: config.body }),
        ports,
    );
    const handover = await keepPost(config.name, write, ports);
    console.log(`Published live post ${entity.id} for thread config ${config.name}.`);
    await finishHandover({ config, handover, ports });
}

export async function rotateLivePost(
    previousPost: ManagedPost | undefined,
    config: ThreadConfig,
    ports: PublishPorts & Readonly<{ manual?: boolean }>,
): Promise<"published" | "rotated" | "held" | "skipped"> {
    const verdict = ports.manual === true ? "publish" : await guardPublication(config.name, ports);
    if (verdict !== "publish") {
        return verdict;
    }
    await publishReplacement(previousPost, config, ports);
    return previousPost === undefined ? "published" : "rotated";
}

function describeRotationReason(reason: RotationReason): string {
    return reason.kind === "comment cap"
        ? `which has reached its comment cap of ${String(reason.commentCap)}`
        : `whose rotation time ${reason.rotationTime.toISOString()} has passed`;
}

/**
 * Brings a live post that is not due up to date: its body (unless a moderator set its own text), its comment cap
 * renewed, and its place in the highlights when its thread config's pin setting changed.
 */
async function updateLivePost(post: ManagedPost, config: ThreadConfig, ports: PublishPorts): Promise<ThreadOutcome> {
    const ownText = await ports.livePosts.getOwnText(post.id);
    const bodyChanged = ownText === undefined && post.body?.trim() !== config.body.trim();
    if (bodyChanged) {
        console.log(`Updating the body of live post ${post.id} for thread config ${config.name}.`);
        await post.edit({ text: config.body });
    } else if (ownText !== undefined) {
        console.log(
            `Live post ${post.id} of thread config ${config.name} keeps the own text${ownText.moderator === "" ? "" : ` u/${ownText.moderator} set`}.`,
        );
    }

    await keepCommentCap(post.id, config, ports);
    const moved = await applyPinChange(post, config, ports);
    return bodyChanged || moved ? "updated" : "unchanged";
}

/**
 * Rotates a live post that is due, logging why, or ends it where its thread ends instead (a sunset, or a one-off
 * thread); otherwise brings it up to date.
 */
async function refreshLivePost(post: ManagedPost, config: ThreadConfig, ports: PublishPorts): Promise<ThreadOutcome> {
    const due = findDueAction(post, triggersOf(config), ports.now());
    if (due === undefined) {
        return await updateLivePost(post, config, ports);
    }

    if (due.kind === "end") {
        return (await endOnItsOwn(config, due.reason, ports)) === "ended" ? "ended" : "unchanged";
    }

    console.log(
        `Rotating thread config ${config.name}: replacing live post ${post.id}, ${describeRotationReason(due.reason)}.`,
    );
    return await rotateLivePost(post, config, ports);
}

/** Finishes the thread config's handover if a rotation left one unfinished; true when there was one. */
export async function resumeHandover(config: ThreadConfig, ports: PublishPorts): Promise<boolean> {
    await resumePost(config.name, ports);
    const handover = (await ports.livePosts.handovers())[config.name];
    if (handover === undefined) {
        return false;
    }

    console.log(`Finishing the handover of thread config ${config.name} to live post ${handover.newPostId}.`);
    await finishHandover({ config, handover, ports });
    return true;
}

/** What a refresh that changed nothing else reports: "resumed" when it finished a handover. */
function finishedOutcome(resumed: boolean): ThreadOutcome {
    return resumed ? "resumed" : "unchanged";
}

/** An ended thread's refresh: its live post ended, after any handover a rotation left unfinished. */
async function refreshEnded(config: ThreadConfig, resumed: boolean, ports: PublishPorts): Promise<ThreadOutcome> {
    if ((await endLivePost(config, "because its thread config has ended", ports)) === "ended") {
        return "ended";
    }

    return finishedOutcome(resumed);
}

/**
 * A running thread's refresh: its live post published, rotated or updated. `finished` says a handover or an ending
 * was just finished, so an otherwise unchanged refresh reports it.
 */
async function refreshRunning(config: ThreadConfig, finished: boolean, ports: PublishPorts): Promise<ThreadOutcome> {
    const postId = await ports.livePosts.get(config.name);
    if (postId === undefined) {
        return await rotateLivePost(undefined, config, ports);
    }

    const outcome = await refreshLivePost(await ports.posts.get(postId), config, ports);
    if (outcome === "unchanged" || outcome === "updated") {
        await finishRecheck(config.name, ports);
    }
    return finished && outcome === "unchanged" ? "resumed" : outcome;
}

/**
 * A refresh, holding the thread config's lock: any handover finished, and any ending recorded before the thread
 * changed (started again, or paused, before its ending finished); then by its lifecycle: a running thread's live post
 * published, rotated or updated (a new one after an ending, as Start again promises), an ended one's live post ended,
 * a paused one left as it is.
 */
export async function refreshUnlocked(config: ThreadConfig, ports: PublishPorts): Promise<ThreadOutcome> {
    const resumed = await resumeHandover(config, ports);
    const lifecycle = lifecycleOf(config);
    if (lifecycle === "ended") {
        return await refreshEnded(config, resumed, ports);
    }

    const endedEarlier = await finishRecordedEnding(config.name, ports);
    if (lifecycle === "paused") {
        return endedEarlier ? "ended" : finishedOutcome(resumed);
    }

    return await refreshRunning(config, resumed || endedEarlier, ports);
}
