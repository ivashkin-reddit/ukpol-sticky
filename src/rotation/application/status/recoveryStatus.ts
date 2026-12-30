import { uncertain } from "../../domain/recoveryRules.js";
import type { PendingWrite, RotationPorts } from "../../ports.js";

type RecoveryPorts = Readonly<{
    journal: Pick<RotationPorts["journal"], "all">;
    livePosts: Pick<RotationPorts["livePosts"], "handovers" | "endings">;
}>;

/** Only the information a moderator needs to locate an uncertain post or note. */
export interface WriteReview {
    readonly name: string;
    readonly attempt: string;
    readonly kind: PendingWrite["kind"];
    readonly parent: string | undefined;
    readonly started: number;
}

export async function pendingReviews(ports: Pick<RecoveryPorts, "journal">): Promise<readonly WriteReview[]> {
    const writes = await ports.journal.all();
    return Object.entries(writes).flatMap(([name, write]: readonly [string, PendingWrite]): WriteReview[] => {
        const { attempt, kind, parent, started } = write;
        return uncertain(write) ? [{ name, attempt, kind, parent, started }] : [];
    });
}

/** Pausing new work still allows these handovers, endings and submissions to finish. */
export async function threadsInProgress(ports: RecoveryPorts): Promise<readonly string[]> {
    const [handovers, endings, writes] = await Promise.all([
        ports.livePosts.handovers(),
        ports.livePosts.endings(),
        ports.journal.all(),
    ]);
    return [...new Set([...Object.keys(handovers), ...Object.keys(endings), ...Object.keys(writes)])];
}

/** A successor can be durable before its pin succeeds and the live mapping switches. */
export async function matchesLivePost(
    name: string,
    expected: string | null,
    { livePosts }: Pick<RotationPorts, "livePosts">,
): Promise<boolean> {
    const [postId, handovers] = await Promise.all([livePosts.get(name), livePosts.handovers()]);
    return (postId ?? null) === expected && !Object.hasOwn(handovers, name);
}

export async function pendingWriteNames({ journal }: Pick<RecoveryPorts, "journal">): Promise<readonly string[]> {
    return Object.keys(await journal.all());
}
