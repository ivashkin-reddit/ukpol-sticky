import { HighlightsBusy, withHighlightSession } from "../../../highlights/index.js";
import type { HighlightSession } from "../../../highlights/index.js";
import type { PendingRefresh, RotationPorts } from "../../ports.js";
import { finishRecordedEnding } from "./ending.js";

export type ForgetPorts = Pick<
    RotationPorts,
    | "appliedThreadConfigs"
    | "highlights"
    | "highlightLock"
    | "journal"
    | "now"
    | "nextAttempt"
    | "livePosts"
    | "posts"
    | "refreshJobs"
    | "refreshStatus"
    | "threadConfigs"
    | "threadFailureAlert"
    | "threadLocks"
>;

/** What forgetting a deleted thread config left of its live post, for the log line. */
function describeLeft(endedFirst: boolean, postId: string | undefined): string {
    if (endedFirst) {
        return "the ending of its live post was finished first";
    }

    return postId === undefined ? "it had no live post" : `its live post ${postId} stays as it is`;
}

/**
 * Forgets one thread config whose lock this invocation holds, and logs it, naming the live post it leaves as it is. An
 * ending recorded and left unfinished is finished first, so no live post is left half ended with no thread to finish
 * it; if that fails, nothing is forgotten, and the next refresh check tries again.
 */
async function forgetHeld(configName: string, ports: ForgetPorts & HighlightSession): Promise<void> {
    const endedFirst = await finishRecordedEnding(configName, ports);
    const postId = (await ports.livePosts.all())[configName];
    await ports.livePosts.forget([configName], postId === undefined ? [] : [postId]);
    await ports.appliedThreadConfigs.forget([configName]);
    await ports.journal.saveWindow(configName, undefined);
    await ports.refreshStatus.forget([configName]);
    await ports.threadFailureAlert(configName).release();
    await ports.refreshJobs.cancelFor(configName);
    console.log(`Forgot deleted thread config ${configName}; ${describeLeft(endedFirst, postId)}.`);
}

function leaveForCheck(configName: string): false {
    console.log(`Left deleted thread config ${configName} for the next refresh check: the highlights are changing.`);
    return false;
}

/** Forgets one thread config holding its lock; false, logged, while another invocation holds it. */
async function forgetLocked(configName: string, ports: ForgetPorts): Promise<boolean> {
    if (!(await ports.threadLocks.tryLock(configName))) {
        console.log(
            `Left deleted thread config ${configName} for the next refresh check: a refresh of it holds its lock.`,
        );
        return false;
    }

    try {
        await withHighlightSession(ports.highlightLock, async (session: HighlightSession): Promise<void> => {
            await forgetHeld(configName, { ...ports, ...session });
        });
    } catch (error: unknown) {
        if (!(error instanceof HighlightsBusy)) {
            throw error;
        }
        return leaveForCheck(configName);
    } finally {
        await ports.threadLocks.unlock(configName);
    }

    return true;
}

/**
 * Forgets the named thread configs, as when they were deleted: their live posts, unfinished handovers and comment caps,
 * their applied versions and refresh status, their failure alerts' latches, and their pending refreshes. Each is
 * forgotten holding its lock, as a refresh is, so forgetting never interleaves with a rotation; one whose lock another
 * invocation holds is left for the next refresh check. Returns the names forgotten. A thread config added later under
 * the same name starts clean.
 */
export async function forgetThreadConfigs(
    configNames: readonly string[],
    ports: ForgetPorts,
): Promise<readonly string[]> {
    const forgotten = await Promise.all(
        configNames.map(async (configName: string): Promise<string | undefined> =>
            (await forgetLocked(configName, ports)) ? configName : undefined,
        ),
    );
    return forgotten.filter((configName): configName is string => configName !== undefined);
}

/** The names of the thread configs the app has recorded: by a live post or handover, an applied version, or a job. */
async function findRecordedConfigNames(ports: ForgetPorts): Promise<ReadonlySet<string>> {
    const pendingNames = (await ports.refreshJobs.pending()).flatMap((refresh: PendingRefresh): string[] =>
        refresh.configName === undefined ? [] : [refresh.configName],
    );
    return new Set([
        ...(await ports.livePosts.configNames()),
        ...(await ports.appliedThreadConfigs.configNames()),
        ...pendingNames,
    ]);
}

/**
 * Forgets every thread config the app has recorded that was deleted, and logs which. Paused thread configs are kept:
 * their live posts stay theirs. The stored thread configs are read after the recorded names, never taken from earlier,
 * so one added in between is kept.
 */
export async function forgetRemovedThreadConfigs(ports: ForgetPorts): Promise<void> {
    const recorded = await findRecordedConfigNames(ports);
    const kept = new Set((await ports.threadConfigs()).map((config): string => config.name));
    const deleted = [...recorded].filter((configName): boolean => !kept.has(configName));
    if (deleted.length > 0) {
        console.log(`Forgetting deleted thread configs: ${deleted.join(", ")}.`);
        await forgetThreadConfigs(deleted, ports);
    }
}
