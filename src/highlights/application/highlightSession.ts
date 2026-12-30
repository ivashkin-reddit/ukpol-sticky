import type { HighlightLock, HighlightSession } from "../ports.js";

export class HighlightsBusy extends Error {}

/** Reserve only when the operation needs the shared list. Keep the claim across all its related steps. */
export async function withHighlightSession<Result>(
    lock: HighlightLock,
    run: (session: HighlightSession) => Promise<Result>,
): Promise<Result> {
    let claim: ReturnType<HighlightLock> | undefined;
    let release: (() => Promise<void>) | undefined;
    const reserveHighlights = async (): Promise<void> => {
        claim ??= lock();
        release = await claim;
        if (release === undefined) {
            throw new HighlightsBusy("Another action is changing the highlights.");
        }
    };
    try {
        return await run({ reserveHighlights });
    } finally {
        // A release failure must neither hide a Reddit error nor turn a completed pin into a failed action.
        await release?.().catch((): void => {
            console.error("Could not release the highlights lock. It expires on its own within two minutes.");
        });
    }
}
