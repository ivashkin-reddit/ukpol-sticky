import type { RotationPorts } from "../ports.js";
import { forgetDeletedPost } from "../rotation.js";
import { expireAttribution, forgetDeletedNote, releaseDeletedPost } from "./deletions.js";

async function clean(id: string, ports: RotationPorts): Promise<void> {
    if (id.startsWith("t1_")) {
        await forgetDeletedNote(id, ports);
        return;
    }
    let name: string | undefined;
    try {
        name = await forgetDeletedPost(id, ports.livePosts);
        await releaseDeletedPost(id, ports);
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
