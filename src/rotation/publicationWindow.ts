import { PUBLICATION_PERIOD_MS, MAX_POSTS } from "./domain/publicationRules.js";
import type { PendingWrite, WriteJournal, RotationPorts, PublicationWindow } from "./ports.js";

type Publication = PublicationWindow["posts"][number];
function recent(state: PublicationWindow): readonly Publication[] {
    return state.posts.filter((item: Publication): boolean => item.started > Date.now() - PUBLICATION_PERIOD_MS);
}
export function deadline(state: PublicationWindow): Date | undefined {
    const active = recent(state);
    return active.length < MAX_POSTS
        ? undefined
        : new Date(Math.min(...active.map((item: Publication): number => item.started)) + PUBLICATION_PERIOD_MS);
}
export async function finishRecheck(name: string, journal: WriteJournal): Promise<void> {
    const state = await journal.window(name);
    if (state.held && deadline(state) === undefined) {
        await journal.saveWindow(name, { posts: recent(state), held: false });
    }
}

export async function heldUntil(name: string, { journal }: Pick<RotationPorts, "journal">): Promise<Date | undefined> {
    const state = await journal.window(name);
    return state.held ? deadline(state) : undefined;
}
export async function rememberPublication(name: string, write: PendingWrite, journal: WriteJournal): Promise<void> {
    if (write.manual) {
        return;
    }
    const items = recent(await journal.window(name)).filter(
        (item: Publication): boolean => item.attempt !== write.attempt,
    );
    const posts = [...items, { attempt: write.attempt, started: write.started }].slice(-MAX_POSTS);
    await journal.saveWindow(name, { posts, held: false });
}
export async function guardPublication(
    name: string,
    ports: Pick<RotationPorts, "journal" | "notifyModerators">,
): Promise<"publish" | "held" | "skipped"> {
    const state = await ports.journal.window(name);
    const until = deadline(state);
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
