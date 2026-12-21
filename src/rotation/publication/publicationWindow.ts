import { publicationDeadline, recentPublications, recordPublication } from "../domain/publicationRules.js";
import type { PendingWrite, WriteJournal, RotationPorts } from "../ports.js";

export async function finishRecheck(name: string, journal: WriteJournal): Promise<void> {
    const state = await journal.window(name);
    const now = Date.now();
    if (state.held && publicationDeadline(state, now) === undefined) {
        await journal.saveWindow(name, { posts: recentPublications(state, now), held: false });
    }
}

export async function heldUntil(name: string, { journal }: Pick<RotationPorts, "journal">): Promise<Date | undefined> {
    const state = await journal.window(name);
    return state.held ? publicationDeadline(state, Date.now()) : undefined;
}

export async function rememberPublication(name: string, write: PendingWrite, journal: WriteJournal): Promise<void> {
    if (write.manual) {
        return;
    }
    const state = await journal.window(name);
    const post = { attempt: write.attempt, started: write.started };
    await journal.saveWindow(name, recordPublication(state, post, Date.now()));
}

export async function guardPublication(
    name: string,
    ports: Pick<RotationPorts, "journal" | "notifyModerators">,
): Promise<"publish" | "held" | "skipped"> {
    const state = await ports.journal.window(name);
    const until = publicationDeadline(state, Date.now());
    if (until === undefined) {
        return "publish";
    }
    if (state.held) {
        return "skipped";
    }
    await ports.journal.saveWindow(name, { ...state, held: true });
    await ports.notifyModerators({
        subject: `Sticky Manager is holding automatic posts for ${name}`,
        bodyMarkdown: `Three automatic posts in 15 minutes. The next check is ${until.toISOString()}. Sticky Manager will recheck the current thread then. Check its comment cap, schedule and any removals. Pause it to stop new posts.`,
    });
    return "held";
}
