export interface PendingWrite {
    readonly attempt: string;
    readonly content?: string;
    readonly kind: "post" | "endNote" | "finalNote";
    readonly version: string;
    readonly started: number;
    readonly parent?: string;
    readonly slot?: number;
    readonly result?: string;
    readonly manual: boolean;
}

export interface RedditIdentity {
    readonly id: string;
    readonly authorName: string;
    readonly subredditId: string;
    readonly removed: boolean;
    readonly createdAt: Date;
}
const CLOCK_ROUNDING = 1000;
const ACCEPTANCE_WINDOW = 120_000;
export function matches(
    item: RedditIdentity,
    op: PendingWrite,
    request: Readonly<{ id: string | undefined; appSlug: string; subredditId: string; now: number }>,
): boolean {
    const time = item.createdAt.getTime();
    return (
        item.id === request.id &&
        !item.removed &&
        item.authorName.toLowerCase() === request.appSlug.toLowerCase() &&
        item.subredditId === request.subredditId &&
        time >= op.started - CLOCK_ROUNDING &&
        time <= Math.min(request.now + CLOCK_ROUNDING, op.started + ACCEPTANCE_WINDOW)
    );
}

/** Never attach another thread’s result or guess which identical, overlapping write produced it. */
export function conflicts(op: PendingWrite, id: string, claims: readonly PendingWrite[]): boolean {
    return claims.some(
        (other: PendingWrite): boolean =>
            other.result === id ||
            (other.kind === "post" &&
                other.attempt !== op.attempt &&
                other.result === undefined &&
                Math.abs(other.started - op.started) <= ACCEPTANCE_WINDOW + CLOCK_ROUNDING &&
                other.content === op.content),
    );
}

export function uncertain(write: PendingWrite | undefined): boolean {
    return write !== undefined && write.result === undefined;
}
