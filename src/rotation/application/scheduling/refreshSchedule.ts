import { isOneOff, lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { uncertain } from "../../domain/recoveryRules.js";
import { findInactiveRefresh, findNextRefresh, isRetryToCome } from "../../domain/refreshRules.js";
import type { NextRefresh, ThreadRefreshState } from "../../domain/refreshRules.js";
import { findDueTime } from "../../domain/rotationRules.js";
import type {
    PendingWrite,
    PendingRefresh,
    RefreshJobs,
    RefreshStatus,
    RefreshStatusStore,
    RotationPorts,
} from "../../ports.js";
import { forgetRemovedThreadConfigs, forgetThreadConfigs } from "../publication/forgetThreadConfigs.js";
import type { ForgetPorts } from "../publication/forgetThreadConfigs.js";
import { heldUntil } from "../readPublicationWindow.js";
import { inRefreshOrder } from "../threadConfigOrder.js";
import { hasDueTime, triggersOf } from "../triggers.js";
import { finishScheduling } from "./finishScheduling.js";
import { alertingOnRefreshFailure } from "./refreshFailures.js";
import type { RefreshFailureAlertPorts } from "./refreshFailures.js";
import { requestSoon } from "./threadRefreshes.js";

export type SchedulePorts = ForgetPorts & Pick<RotationPorts, "posts">;

export type RequestPorts = RefreshFailureAlertPorts & SchedulePorts;

/** The thread config named `configName`, running or paused; undefined once it is deleted. */
export function findThreadConfig(configs: readonly ThreadConfig[], configName: string): ThreadConfig | undefined {
    return configs.find((config: ThreadConfig): boolean => config.name === configName);
}

/** The running thread config named `configName`; undefined when it is paused or deleted. */
export function findRunningThreadConfig(
    configs: readonly ThreadConfig[],
    configName: string,
): ThreadConfig | undefined {
    return inRefreshOrder(configs).find((config: ThreadConfig): boolean => config.name === configName);
}

/** A paused thread config's refreshes stop: its pending refresh is cancelled, and its status records none. */
export async function stopRefreshing(
    configName: string,
    ports: Pick<RotationPorts, "refreshJobs" | "refreshStatus">,
    state: "ended" | "paused" | "review" = "paused",
): Promise<void> {
    await ports.refreshJobs.cancelFor(configName);
    await ports.refreshStatus.recordNextRefresh(configName, undefined);
    console.log(
        `Thread config ${configName} ${{ ended: "has ended", review: "needs moderator review", paused: "is paused" }[state]}, so no refresh of it is scheduled.`,
    );
}

/** Thread configs by name, for a log line: "thread config a" or "thread configs a, b". */
export function describeThreadConfigs(configNames: readonly string[]): string {
    return `${configNames.length === 1 ? "thread config" : "thread configs"} ${configNames.join(", ")}`;
}

/**
 * A retry, a saved change or an unfinished handover takes precedence over the due time. In particular, scheduling
 * a retry must still work when Reddit cannot read the post that just failed to refresh.
 */
async function readRefreshState(
    config: ThreadConfig,
    failed: boolean,
    ports: SchedulePorts,
): Promise<ThreadRefreshState> {
    const applied = await ports.appliedThreadConfigs.matches(config);
    const postId = await ports.livePosts.get(config.name);
    const hasUnfinishedHandover = Object.hasOwn(await ports.livePosts.handovers(), config.name);
    const needsDueTime = applied && !failed && !hasUnfinishedHandover && hasDueTime(config);
    return {
        applied,
        failed,
        hasLivePost: postId !== undefined,
        hasUnfinishedHandover,
        dueTime:
            postId === undefined || !needsDueTime
                ? undefined
                : findDueTime((await ports.posts.get(postId)).createdAt, triggersOf(config)),
    };
}

/**
 * Puts `next` in place as the thread config's one pending refresh, records it and logs it; none when undefined, when
 * only its comment cap rotates it, or ends a one-off thread.
 */
async function applyNextRefresh(
    config: ThreadConfig,
    next: NextRefresh | undefined,
    ports: SchedulePorts,
): Promise<void> {
    const configName = config.name;
    if (next === undefined) {
        await ports.refreshJobs.cancelFor(configName);
        await ports.refreshStatus.recordNextRefresh(configName, undefined);
        console.log(
            `Thread config ${configName} has no schedule, so only its comment cap ${isOneOff(config) ? "ends" : "rotates"} it.`,
        );
        return;
    }

    await ports.refreshJobs.replaceFor(configName, next.at);
    await ports.refreshStatus.recordNextRefresh(configName, next);
    console.log(`Next refresh of thread config ${configName} scheduled for ${next.at.toISOString()}, ${next.reason}.`);
}

async function hasPendingRetry(
    configName: string,
    now: Date,
    ports: Pick<SchedulePorts, "refreshJobs">,
): Promise<boolean> {
    const pending = await ports.refreshJobs.pending();
    return pending.some(
        (refresh: PendingRefresh): boolean => refresh.configName === configName && isRetryToCome(refresh.runAt, now),
    );
}

/** An acknowledged post can precede its handover record. Never publish another one to recover it. */
async function remainingWork(
    config: ThreadConfig,
    write: PendingWrite | undefined,
    ports: Pick<SchedulePorts, "livePosts">,
): Promise<"handover" | "ending" | undefined> {
    if (write !== undefined) {
        return write.kind === "finalNote" ? "ending" : "handover";
    }
    if (Object.hasOwn(await ports.livePosts.handovers(), config.name)) {
        return "handover";
    }
    const ending =
        Object.hasOwn(await ports.livePosts.endings(), config.name) ||
        (lifecycleOf(config) === "ended" && (await ports.livePosts.get(config.name)) !== undefined);
    return ending ? "ending" : undefined;
}

type ScheduleCause = "pause" | "failure" | "next";

async function scheduleInactive(
    config: ThreadConfig,
    state: Readonly<{ cause: ScheduleCause; write: PendingWrite | undefined; lifecycle: "paused" | "ended" }>,
    ports: SchedulePorts,
): Promise<void> {
    const work = await remainingWork(config, state.write, ports);
    const now = new Date(ports.now());
    const next = findInactiveRefresh({ failed: state.cause === "failure", work }, now);
    if (next === undefined) {
        await stopRefreshing(config.name, ports, state.lifecycle);
        return;
    }
    if (state.cause === "pause" && (await hasPendingRetry(config.name, now, ports))) {
        return;
    }
    await applyNextRefresh(config, next, ports);
}

async function scheduleRunning(config: ThreadConfig, failed: boolean, ports: SchedulePorts): Promise<void> {
    const configName = config.name;
    const held = await heldUntil(configName, ports);
    if (held !== undefined && !Object.hasOwn(await ports.livePosts.handovers(), configName)) {
        await applyNextRefresh(
            config,
            { at: held, reason: "to recheck after three automatic posts in 15 minutes" },
            ports,
        );
        return;
    }
    await applyNextRefresh(
        config,
        findNextRefresh(await readRefreshState(config, failed, ports), new Date(ports.now())),
        ports,
    );
}

async function scheduleCurrent(
    config: ThreadConfig,
    state: Readonly<{ cause: ScheduleCause; write: PendingWrite | undefined }>,
    ports: SchedulePorts,
): Promise<void> {
    const lifecycle = lifecycleOf(config);
    if (lifecycle === "running") {
        await scheduleRunning(config, state.cause === "failure", ports);
    } else {
        await scheduleInactive(config, { lifecycle, ...state }, ports);
    }
}

async function scheduleThread(configName: string, cause: ScheduleCause, ports: SchedulePorts): Promise<void> {
    // Read first, so thread configs that cannot be read fail before any pending refresh is replaced.
    const config = findThreadConfig(await ports.threadConfigs(), configName);
    // A delayed pause follow-up must not cancel work requested by a later save.
    if (cause === "pause" && (config === undefined || lifecycleOf(config) !== "paused")) {
        return;
    }
    const write = await ports.journal.read(configName);
    if (uncertain(write)) {
        await stopRefreshing(configName, ports, "review");
        return;
    }
    if (config === undefined) {
        await forgetThreadConfigs([configName], ports);
    } else {
        await scheduleCurrent(config, { cause, write }, ports);
    }
}

/**
 * Schedules the thread config's next refresh, as after a refresh of it succeeded or at the upgrade; see
 * findNextRefresh and findInactiveRefresh.
 */
export async function scheduleNextRefresh(configName: string, ports: SchedulePorts): Promise<void> {
    await scheduleThread(configName, "next", ports);
}

/** Cancel ordinary work while keeping a timely retry for actions Reddit already accepted. */
export async function pauseRefreshes(configName: string, ports: SchedulePorts): Promise<void> {
    await scheduleThread(configName, "pause", ports);
}

/**
 * After the thread config's refresh failed, makes sure a refresh retries it within the retry delay, unless a refresh of
 * it still to come runs before then. While Reddit is down every comment on a full thread fails the same way, and
 * rescheduling for each would churn the scheduler into its limit of 60 new jobs a minute. A refresh whose time has come
 * does not count: the failed refresh's own job is still listed while it runs.
 */
export async function scheduleRetry(configName: string, ports: SchedulePorts): Promise<void> {
    if (!(await hasPendingRetry(configName, new Date(ports.now()), ports))) {
        await scheduleThread(configName, "failure", ports);
    }
}

/**
 * Requests a refresh of every running thread config, due in a second, and forgets deleted thread configs; `why` ends
 * the log line. A thread config whose pending refresh is due at once keeps it, so repeated saves do
 * not spend the scheduler's limit of 60 new jobs a minute. A failure alerts moderators.
 */
export async function requestEveryThreadRefresh(ports: RequestPorts, why: string): Promise<void> {
    await alertingOnRefreshFailure(ports, async (): Promise<void> => {
        const configNames = inRefreshOrder(await ports.threadConfigs()).map((config): string => config.name);
        const pending = await ports.refreshJobs.pending();
        await finishScheduling(
            configNames.map(async (configName: string): Promise<void> => {
                await requestSoon(configName, pending, ports);
            }),
        );
        await forgetRemovedThreadConfigs(ports);
        console.log(
            configNames.length === 0
                ? "No thread configs are running, so no refresh is requested."
                : `Requested a refresh of ${describeThreadConfigs(configNames)}: ${why}.`,
        );
    });
}

/** Schedules every thread config's next refresh, then cancels refreshes from before the upgrade, as at the upgrade. */
export async function scheduleEveryThreadRefresh(ports: SchedulePorts): Promise<void> {
    const configs = inRefreshOrder(await ports.threadConfigs());
    await finishScheduling(
        configs.map(async (config): Promise<void> => {
            const id = await ports.livePosts.get(config.name);
            if (id !== undefined && config.maxComments != null) {
                await ports.livePosts.storeCommentCap(id, config.maxComments);
            }
            await scheduleNextRefresh(config.name, ports);
        }),
    );
    await ports.refreshJobs.cancelUnassigned();
}

/** Starts the hourly refresh check, replacing any earlier one. */
export async function startRefreshCheck(refreshJobs: RefreshJobs): Promise<void> {
    await refreshJobs.startHourlyCheck();
}

/**
 * Starts the hourly refresh check again if it has gone. Every refresh calls this, and the check requests a refresh
 * when one is missing, so each keeps the other going.
 */
export async function keepRefreshCheckRunning(refreshJobs: RefreshJobs): Promise<void> {
    if (await refreshJobs.hasHourlyCheck()) {
        return;
    }

    console.error("The hourly refresh check was missing, so it was started again.");
    await refreshJobs.startHourlyCheck();
}

/** Whether each named thread config's refreshes are running, for moderators. */
export async function getRefreshStatus(
    refreshStatus: RefreshStatusStore,
    configNames: readonly string[],
): Promise<Readonly<Record<string, RefreshStatus>>> {
    return await refreshStatus.read(configNames);
}
