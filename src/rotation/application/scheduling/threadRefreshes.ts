import { addSeconds } from "date-fns";
import { uncertain } from "../../domain/recoveryRules.js";
import { isDueAtOnce } from "../../domain/refreshRules.js";
import type { PendingRefresh, RotationPorts } from "../../ports.js";
import { forgetThreadConfigs } from "../publication/forgetThreadConfigs.js";
import type { ForgetPorts } from "../publication/forgetThreadConfigs.js";

type RefreshRequestPorts = Pick<RotationPorts, "now" | "journal" | "refreshJobs" | "refreshStatus">;

// A refresh requested now, as after a config page save, runs a second later.
const REQUESTED_REFRESH_DELAY_SECONDS = 1;
// Even ten waiting threads can retry within the scheduler's 60 new jobs per minute.
const HIGHLIGHT_RETRY_SECONDS = 15;

async function requestAt(configName: string, refreshAt: Date, ports: RefreshRequestPorts): Promise<boolean> {
    if (uncertain(await ports.journal.read(configName))) {
        return false;
    }
    await ports.refreshJobs.replaceFor(configName, refreshAt);
    await ports.refreshStatus.recordNextRefresh(configName, { at: refreshAt, reason: "requested" });
    return true;
}

/** Requests a refresh one second from now, replacing its pending ones. */
export async function requestThreadRefresh(configName: string, ports: RefreshRequestPorts): Promise<void> {
    await requestAt(configName, addSeconds(new Date(ports.now()), REQUESTED_REFRESH_DELAY_SECONDS), ports);
}

/** Retry a busy list without treating contention as a failed refresh or counting the running job as its own retry. */
export async function deferForHighlights(configName: string, ports: RefreshRequestPorts): Promise<void> {
    const now = new Date(ports.now());
    const retry = addSeconds(now, HIGHLIGHT_RETRY_SECONDS);
    const pending = await ports.refreshJobs.pending();
    const queued = pending.find(
        (job: PendingRefresh): boolean => job.configName === configName && job.runAt > now && job.runAt <= retry,
    );
    const prefix = `Deferred thread config ${configName}: another action is changing the highlights.`;
    if (queued !== undefined) {
        console.log(`${prefix} Kept the pending refresh at ${queued.runAt.toISOString()}.`);
    } else if (await requestAt(configName, retry, ports)) {
        console.log(`${prefix} Scheduled a refresh for ${retry.toISOString()}.`);
    } else {
        console.log(`${prefix} No retry scheduled while a moderator needs to check a Reddit submission.`);
    }
}

/** Requests a refresh of the thread config soon, unless one of it already pending is due at once. */
export async function requestSoon(
    configName: string,
    pending: readonly PendingRefresh[],
    ports: RefreshRequestPorts,
): Promise<void> {
    const now = new Date(ports.now());
    const dueAtOnce = pending.some(
        (refresh: PendingRefresh): boolean => refresh.configName === configName && isDueAtOnce(refresh.runAt, now),
    );
    if (!dueAtOnce) {
        await requestThreadRefresh(configName, ports);
    }
}

// What a saved change asks of rotation, through configuration's ThreadRefreshes port, which src/composition/index.ts wires
// to these: a refresh of a thread it changed, deleted threads forgotten, and a live post's own text forgotten before its
// new body applies. A pause preserves recorded work through pauseRefreshes (refreshSchedule.ts).

/** Requests a refresh of a thread a saved change touched, due in a second; `reason` says who or what asked. */
export async function requestRefreshOf(configName: string, reason: string, ports: RefreshRequestPorts): Promise<void> {
    await requestThreadRefresh(configName, ports);
    console.log(`Requested a refresh of thread config ${configName}: ${reason}.`);
}

/**
 * Forgets deleted threads, each under its lock, logging each with the live post it leaves; one a refresh holds is left
 * for the next refresh check.
 */
export async function forgetDeletedThreads(configNames: readonly string[], ports: ForgetPorts): Promise<void> {
    await forgetThreadConfigs(configNames, ports);
}

/** Forgets the own text of the thread's live post, so its next refresh gives it the thread's body. */
export async function dropOwnText(configName: string, ports: Pick<RotationPorts, "livePosts">): Promise<void> {
    const postId = await ports.livePosts.get(configName);
    if (postId !== undefined) {
        await ports.livePosts.forgetOwnText(postId);
        console.log(
            `Live post ${postId} of thread config ${configName} takes its thread's new body: its own text is forgotten.`,
        );
    }
}
