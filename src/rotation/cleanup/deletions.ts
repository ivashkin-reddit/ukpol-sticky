import { oldestKept } from "../../changes/index.js";
import type { RotationPorts, Handover, Ending, PendingWrite } from "../ports.js";

type State = Pick<RotationPorts, "journal" | "livePosts">;

async function releaseWrite(id: string, ports: State): Promise<void> {
    const writes = Object.entries(await ports.journal.all());
    await Promise.all(
        writes.map(async ([name, op]: readonly [string, PendingWrite]): Promise<void> => {
            if (op.result === id || (op.kind !== "post" && op.parent === id)) {
                await ports.journal.clear(name);
            } else if (op.kind === "post" && op.parent === id) {
                const withoutParent = { ...op };
                delete withoutParent.parent;
                await ports.journal.store(name, withoutParent);
            }
        }),
    );
}
export async function releaseDeletedPost(id: string, ports: State): Promise<void> {
    await releaseWrite(id, ports);
    await ports.livePosts.forgetOwnText(id);
    await ports.livePosts.forgetCommentCap(id);
}
export async function forgetDeletedNote(id: string, ports: State): Promise<void> {
    const [handovers, endings, writes] = await Promise.all([
        ports.livePosts.handovers(),
        ports.livePosts.endings(),
        ports.journal.all(),
    ]);
    const removed = (name: string): boolean => writes[name]?.result === id;
    await Promise.all([
        ...Object.entries(handovers).map(async ([name, handover]: readonly [string, Handover]): Promise<void> => {
            if (handover.endNoteId === id || removed(name)) {
                await ports.livePosts.saveHandover(name, { ...handover, endNoteId: undefined, noteDeleted: true });
            }
        }),
        ...Object.entries(endings).map(async ([name, ending]: readonly [string, Ending]): Promise<void> => {
            if (ending.finalNoteId === id || removed(name)) {
                await ports.livePosts.saveEnding(name, { postId: ending.postId, finalNote: "" });
            }
        }),
    ]);
    if (Object.keys(writes).some(removed)) {
        await releaseWrite(id, ports);
    }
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
