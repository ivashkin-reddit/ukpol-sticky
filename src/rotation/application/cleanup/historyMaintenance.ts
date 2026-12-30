import { oldestKept } from "../../../changes/index.js";
import type { OwnTextRecord, RotationPorts } from "../../ports.js";
import { forgetDeletedPost } from "./deletions.js";

type Edit = readonly [string, OwnTextRecord];
type ThreadEdits = readonly [name: string, edits: readonly Edit[]];
type EditPorts = Pick<RotationPorts, "livePosts" | "threadLocks">;

// A single thread can have edit markers on both sides of a handover. Take its lock once and
// re-read each marker so a concurrent edit or removal wins over this maintenance pass.
async function clearEditors(ports: EditPorts, [name, edits]: ThreadEdits, cutoff: Date): Promise<void> {
    if (!(await ports.threadLocks.tryLock(name))) {
        return;
    }
    try {
        await edits.reduce<Promise<void>>(async (prior: Readonly<Promise<void>>, [id]: Edit): Promise<void> => {
            await prior;
            const current = await ports.livePosts.getOwnText(id);
            if (current?.configName === name && current.moderator !== "" && current.at < cutoff) {
                await ports.livePosts.setOwnText(id, { ...current, moderator: "" });
            }
        }, Promise.resolve());
    } finally {
        await ports.threadLocks.unlock(name);
    }
}

async function expireAttribution(ports: EditPorts, now: Date): Promise<void> {
    const cutoff = oldestKept(now);
    const expired = Object.entries(await ports.livePosts.ownTextRecords()).filter(
        ([, record]: Edit): boolean => record.moderator !== "" && record.at < cutoff,
    );
    const threads = Map.groupBy(expired, ([, record]: Edit): string => record.configName);
    await Promise.all(
        [...threads].map(async (thread: ThreadEdits): Promise<void> => {
            await clearEditors(ports, thread, cutoff);
        }),
    );
}

async function clean(id: string, ports: RotationPorts): Promise<void> {
    if (id.startsWith("t1_")) {
        await forgetDeletedPost(id, ports);
        return;
    }
    let name: string | undefined;
    try {
        name = await forgetDeletedPost(id, ports);
    } finally {
        await ports.changeHistory.removePostTitle(id, name);
    }
}
export async function cleanDeleted(id: string, ports: RotationPorts): Promise<void> {
    try {
        await clean(id, ports);
    } catch (error: unknown) {
        await ports.changeHistory.queueCleanup(id);
        throw error;
    }
}
export async function maintainHistory(ports: RotationPorts, now: Date): Promise<void> {
    await ports.changeHistory.prune(now);
    await expireAttribution(ports, now);
    const pending = await ports.changeHistory.pendingCleanup();
    await Promise.all(
        pending.map(async (id: string): Promise<void> => {
            await clean(id, ports);
            await ports.changeHistory.cleaned(id);
        }),
    );
}
