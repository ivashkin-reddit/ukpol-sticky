import { oldestKept } from "../../../changes/index.js";
import type { RotationPorts, Handover, Ending, PendingWrite } from "../../ports.js";

type State = Pick<RotationPorts, "journal" | "livePosts" | "threadLocks">;

interface References {
    readonly live: Readonly<Record<string, string>>;
    readonly handovers: Readonly<Record<string, Handover>>;
    readonly endings: Readonly<Record<string, Ending>>;
    readonly writes: Readonly<Record<string, PendingWrite>>;
}

async function readReferences(ports: State): Promise<References> {
    const [live, handovers, endings, writes] = await Promise.all([
        ports.livePosts.all(),
        ports.livePosts.handovers(),
        ports.livePosts.endings(),
        ports.journal.all(),
    ]);
    return { live, handovers, endings, writes };
}

function referencedNames(id: string, refs: References): string[] {
    const { live, handovers, endings, writes } = refs;
    const names = new Set([
        ...Object.keys(live),
        ...Object.keys(handovers),
        ...Object.keys(endings),
        ...Object.keys(writes),
    ]);
    return [...names].filter((name: string): boolean =>
        [
            live[name],
            handovers[name]?.oldPostId,
            handovers[name]?.newPostId,
            handovers[name]?.endNoteId,
            endings[name]?.postId,
            endings[name]?.finalNoteId,
            writes[name]?.result,
            writes[name]?.parent,
        ].includes(id),
    );
}

type Deleted = Readonly<{ id: string; name: string; refs: References }>;
async function removeFromHandover({ id, name, refs }: Deleted, { livePosts }: State): Promise<void> {
    const handover = refs.handovers[name];
    const write = refs.writes[name];
    if (handover?.newPostId === id) {
        await livePosts.forgetHandover(name);
    } else if (handover?.oldPostId === id) {
        const { newPostId, slot } = handover;
        await livePosts.saveHandover(name, { newPostId, ...(slot === undefined ? {} : { slot }) });
    } else if (
        handover !== undefined &&
        (handover.endNoteId === id || (write?.result === id && write.kind === "endNote"))
    ) {
        await livePosts.saveHandover(name, { ...handover, endNoteId: undefined, noteDeleted: true });
    }
}
async function removeFromEnding({ id, name, refs }: Deleted, { livePosts }: State): Promise<void> {
    const ending = refs.endings[name];
    const write = refs.writes[name];
    if (ending?.postId === id) {
        await livePosts.forgetEnding(name);
        console.log(`Post ${id} was deleted, so the ending of thread config ${name} is forgotten.`);
    } else if (
        ending !== undefined &&
        (ending.finalNoteId === id || (write?.result === id && write.kind === "finalNote"))
    ) {
        await livePosts.saveEnding(name, { postId: ending.postId, finalNote: "" });
    }
}
async function removeFromJournal({ id, name, refs }: Deleted, { journal }: State): Promise<void> {
    const write = refs.writes[name];
    if (write?.result === id || (write?.parent === id && write.kind !== "post")) {
        await journal.clear(name);
    } else if (write?.parent === id) {
        const withoutParent = { ...write };
        delete withoutParent.parent;
        await journal.store(name, withoutParent);
    }
}
async function removeReferences(deleted: Deleted, ports: State): Promise<void> {
    const { id, name, refs } = deleted;
    if (!id.startsWith("t1_")) {
        await ports.livePosts.forgetOwnText(id);
        await ports.livePosts.forgetCommentCap(id);
    }
    await removeFromHandover(deleted, ports);
    await removeFromEnding(deleted, ports);
    await removeFromJournal(deleted, ports);
    // Removing one post must never discard a recorded successor or a different ending.
    if (refs.live[name] === id) {
        await ports.livePosts.clearMapping(name);
        console.log(
            `Deleted live post ${id} of thread config ${name} was detached. Its next refresh will resume any recorded handover.`,
        );
    }
}

/** Discover affected locks first. All mutation decisions use the state read after acquisition. */
export async function forgetDeletedPost(id: string, ports: State): Promise<string | undefined> {
    const refs = await readReferences(ports);
    const names = referencedNames(id, refs);
    await Promise.all(
        names.map(async (name: string): Promise<void> => {
            if (!(await ports.threadLocks.tryLock(name))) {
                throw new Error(`Deletion cleanup for ${id} is waiting for thread config ${name}.`);
            }
            try {
                await removeReferences({ id, name, refs: await readReferences(ports) }, ports);
            } finally {
                await ports.threadLocks.unlock(name);
            }
        }),
    );
    return names.find(
        (name: string): boolean =>
            refs.live[name] === id || refs.handovers[name]?.oldPostId === id || refs.handovers[name]?.newPostId === id,
    );
}

export async function expireAttribution(ports: RotationPorts, now: Date): Promise<void> {
    const posts = await ports.livePosts.all();
    const cutoff = oldestKept(now);
    await Promise.all(
        Object.entries(posts).map(async ([name, id]: readonly [string, string]): Promise<void> => {
            const record = await ports.livePosts.getOwnText(id);
            if (
                record === undefined ||
                record.moderator === "" ||
                record.at >= cutoff ||
                !(await ports.threadLocks.tryLock(name))
            ) {
                return;
            }
            try {
                const current = await ports.livePosts.getOwnText(id);
                if (current !== undefined && current.at < cutoff) {
                    await ports.livePosts.setOwnText(id, { ...current, moderator: "" });
                }
            } finally {
                await ports.threadLocks.unlock(name);
            }
        }),
    );
}
