import { publicationDeadline, recentPublications, recordPublication } from "../../domain/publicationRules.js";
import { hasRecheck } from "../../domain/refreshRules.js";
import type { PendingWrite, RotationPorts } from "../../ports.js";
import { pendingRunTimesOf } from "../readPublicationWindow.js";

type WindowPorts = Pick<RotationPorts, "journal" | "now">;
export async function finishRecheck(name: string, ports: WindowPorts): Promise<void> {
    const state = await ports.journal.window(name);
    const now = ports.now();
    if (state.held && publicationDeadline(state, now) === undefined) {
        await ports.journal.saveWindow(name, { posts: recentPublications(state, now), held: false });
    }
}

export async function rememberPublication(name: string, write: PendingWrite, ports: WindowPorts): Promise<void> {
    if (write.manual) {
        return;
    }
    const state = await ports.journal.window(name);
    const post = { attempt: write.attempt, started: write.started };
    await ports.journal.saveWindow(name, recordPublication(state, post, ports.now()));
}

export type GuardPorts = WindowPorts & Pick<RotationPorts, "notifyModerators" | "refreshJobs">;
export async function guardPublication(name: string, ports: GuardPorts): Promise<"publish" | "held" | "skipped"> {
    const state = await ports.journal.window(name);
    const until = publicationDeadline(state, ports.now());
    if (until === undefined) {
        return "publish";
    }
    if (state.held) {
        // A save can replace the recheck with an immediate job. Only skip if the deadline is still queued.
        const pending = pendingRunTimesOf(name, await ports.refreshJobs.pending());
        return hasRecheck(pending, until) ? "skipped" : "held";
    }
    await ports.journal.saveWindow(name, { ...state, held: true });
    await ports.notifyModerators({
        subject: `Sticky Manager held posts for ${name}`,
        bodyMarkdown: `Three automatic posts in 15 minutes. The next check is ${until.toISOString()}. Sticky Manager will recheck the current thread then. Check its comment cap, schedule and any removals. Pause it to stop new posts.`,
    });
    return "held";
}
