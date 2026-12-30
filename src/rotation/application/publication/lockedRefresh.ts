import type { ThreadConfig } from "../../../configuration/index.js";
import { failureKind } from "../../../diagnostics/index.js";
import { withHighlightSession } from "../../../highlights/index.js";
import type { HighlightSession } from "../../../highlights/index.js";
import type { RotationPorts } from "../../ports.js";
import { refreshUnlocked } from "./threadRefresh.js";
import type { PublishPorts, ThreadOutcome } from "./threadRefresh.js";

// A refresh run holding its thread config's lock, so no two invocations refresh one thread at once.

/** A refresh of one thread config, run holding its lock. */
export type ThreadRefresher = (config: ThreadConfig, ports: PublishPorts) => Promise<ThreadOutcome>;

/** The ports a refresh holding the thread config's lock uses. */
export type LockedRefreshPorts = Omit<PublishPorts, keyof HighlightSession> &
    Pick<RotationPorts, "threadLocks" | "highlightLock">;

/**
 * Runs `refresh` of a thread config whose lock this invocation holds, releasing the lock if it fails. A failure to
 * release it then is logged rather than thrown, so the refresh's own failure is the one reported; the lock expires on
 * its own.
 */
async function runHoldingLock(
    config: ThreadConfig,
    ports: LockedRefreshPorts,
    refresh: ThreadRefresher,
): Promise<ThreadOutcome> {
    try {
        return await withHighlightSession(
            ports.highlightLock,
            async (session: HighlightSession): Promise<ThreadOutcome> =>
                await refresh(config, { ...ports, ...session }),
        );
    } catch (error: unknown) {
        await ports.threadLocks.unlock(config.name).catch((unlockError: unknown): void => {
            console.error(
                `Could not release the lock on thread config ${config.name} after its refresh failed; the lock expires on its own:`,
                failureKind(unlockError),
            );
        });
        throw error;
    }
}

/**
 * Runs `refresh` holding the thread config's lock, so no other invocation refreshes it at once, and acts on the state
 * the last holder left; "skipped" while another invocation holds the lock.
 */
export async function withThreadLock(
    config: ThreadConfig,
    ports: LockedRefreshPorts,
    refresh: ThreadRefresher,
): Promise<ThreadOutcome> {
    if (!(await ports.threadLocks.tryLock(config.name))) {
        console.log(`Skipping thread config ${config.name}: its lock is held.`);
        return "skipped";
    }

    const outcome = await runHoldingLock(config, ports, refresh);
    await ports.threadLocks.unlock(config.name);
    return outcome;
}

/**
 * Publishes, rotates or updates one thread config's live post, holding the thread config's lock so no other
 * invocation does the same at once. Reads the live post only once it holds the lock, so it acts on the state the last
 * holder left, and first finishes any handover a failed rotation left unfinished. Skips the thread config while
 * another invocation holds its lock.
 */
export async function refreshThread(config: ThreadConfig, ports: LockedRefreshPorts): Promise<ThreadOutcome> {
    return await withThreadLock(config, ports, refreshUnlocked);
}
