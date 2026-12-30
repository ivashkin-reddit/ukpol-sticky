/** A rejected operation must not leave the other threads writing after their caller returns. */
export async function finishScheduling(work: readonly Readonly<Promise<void>>[]): Promise<void> {
    const results = await Promise.allSettled(work);
    for (const result of results) {
        if (result.status === "rejected") {
            const reason: unknown = result.reason;
            throw reason instanceof Error ? reason : new Error("Could not finish scheduling thread refreshes.");
        }
    }
}
