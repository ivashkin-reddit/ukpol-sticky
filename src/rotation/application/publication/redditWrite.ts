import type { ThreadConfig } from "../../../configuration/index.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ManagedPost, ManagedComment, Handover, PendingWrite, RotationPorts, WriteJournal } from "../../ports.js";
import { rememberPublication } from "./publicationWindow.js";

type WritePorts = Pick<RotationPorts, "journal" | "livePosts" | "now">;
export const CHECK_REDDIT =
    "A Reddit write may already have succeeded. Check Reddit before retrying in Sticky Manager threads.";

export class CancelledPublication extends Error {
    public override readonly name = "CancelledPublication";
}
type Details = Omit<PendingWrite, "result" | "started" | "attempt">;
async function checkBeforeSending(check: () => Promise<void>, name: string, journal: WriteJournal): Promise<void> {
    try {
        await check();
    } catch (error: unknown) {
        await journal.clear(name);
        throw error;
    }
}
export async function submitOnce<T extends Readonly<{ id: string }>>(
    target: Readonly<{ name: string; details: Details; check?: () => Promise<void> }>,
    send: () => Promise<T>,
    { journal, now, nextAttempt }: Pick<RotationPorts, "journal" | "now" | "nextAttempt">,
): Promise<Readonly<{ write: PendingWrite; entity: T }>> {
    const { name, details } = target;
    const pending: PendingWrite = { ...details, attempt: nextAttempt(), started: now() };
    if (!(await journal.claim(name, pending))) {
        throw new Error(CHECK_REDDIT);
    }

    if (target.check !== undefined) {
        await checkBeforeSending(target.check, name, journal);
    }
    const entity = await send();
    const write = { ...pending, result: entity.id };
    await journal.store(name, write);
    return { write, entity };
}
export async function keepPost(name: string, pending: PendingWrite, ports: WritePorts): Promise<Handover> {
    if (pending.result === undefined) {
        throw new Error(CHECK_REDDIT);
    }
    const handover: Handover = {
        newPostId: pending.result,
        ...(pending.parent === undefined ? {} : { oldPostId: pending.parent }),
        ...(pending.slot === undefined ? {} : { slot: pending.slot }),
    };
    await rememberPublication(name, pending, ports);
    await ports.livePosts.saveHandover(name, handover);
    await ports.journal.clear(name);
    return handover;
}

export async function resumePost(name: string, ports: WritePorts): Promise<void> {
    const pending = await ports.journal.read(name);
    if (pending?.kind === "post") {
        await keepPost(name, pending, ports);
    }
}

export function postWrite(
    previous: string | undefined,
    slot: number | undefined,
    { config, manual }: Readonly<{ config: ThreadConfig; manual: boolean }>,
): Omit<PendingWrite, "result" | "started" | "attempt"> {
    return {
        kind: "post",
        version: fingerprint(config),
        manual,
        ...(previous === undefined ? {} : { parent: previous }),
        ...(slot === undefined ? {} : { slot }),
    };
}

interface Note {
    readonly kind: "endNote" | "finalNote";
    readonly post: ManagedPost;
    readonly name: string;
    readonly text: string;
    readonly recorded: string | undefined;
    readonly save: (id: string) => Promise<void>;
}

type NotePorts = Pick<RotationPorts, "posts" | "journal" | "now" | "nextAttempt">;
async function resumeNote(note: Note, pending: PendingWrite, ports: NotePorts): Promise<ManagedComment> {
    if (
        pending.kind !== note.kind ||
        pending.parent !== note.post.id ||
        pending.result === undefined ||
        (note.recorded !== undefined && pending.result !== note.recorded)
    ) {
        throw new Error(CHECK_REDDIT);
    }
    if (note.recorded === undefined) {
        await note.save(pending.result);
    }
    await ports.journal.clear(note.name);
    return await ports.posts.getComment(pending.result);
}

export async function noteOnce(note: Note, ports: NotePorts): Promise<ManagedComment> {
    const { kind, post, name, text, recorded } = note;
    const pending = await ports.journal.read(name);
    if (pending !== undefined) {
        return await resumeNote(note, pending, ports);
    }
    if (recorded !== undefined) {
        return await ports.posts.getComment(recorded);
    }
    const { entity } = await submitOnce(
        { name, details: { kind, parent: post.id, manual: false, version: fingerprint([kind, post.id, text]) } },
        async (): Promise<ManagedComment> => await post.addComment({ text }),
        ports,
    );
    await note.save(entity.id);
    await ports.journal.clear(name);
    return entity;
}

export function uncertain(write: PendingWrite | undefined): boolean {
    return write !== undefined && write.result === undefined;
}
