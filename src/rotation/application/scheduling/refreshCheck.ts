import { subDays } from "date-fns";
import { lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { publicationDeadline } from "../../domain/publicationRules.js";
import { CHECK_RUNS_KEPT_DAYS, findMissedChecks, findSubjectCheckFinding } from "../../domain/refreshRules.js";
import type { CheckFinding, CheckSubject } from "../../domain/refreshRules.js";
import type { Ending, Handover, PendingRefresh, RotationPorts } from "../../ports.js";
import { forgetRemovedThreadConfigs } from "../publication/forgetThreadConfigs.js";
import { CHECK_REDDIT, uncertain } from "../publication/redditWrite.js";
import { inRefreshOrder } from "../threadConfigOrder.js";
import { hasDueTime } from "../triggers.js";
import { alertingOnRefreshFailure, describeFailure, reportInterruptedWrite } from "./refreshFailures.js";
import { describeThreadConfigs, requestThreadRefresh, scheduleNextRefresh } from "./refreshSchedule.js";
import type { RequestPorts } from "./refreshSchedule.js";

export type CheckPorts = RequestPorts;

/** What the refresh check reads once, for every thread config. */
interface CheckSnapshot {
    readonly now: Date;
    readonly pending: readonly PendingRefresh[];
    readonly livePostIds: Readonly<Record<string, string>>;
    readonly handovers: Readonly<Record<string, Handover>>;
    readonly endings: Readonly<Record<string, Ending>>;
}

type ThreadCheckFailure = Readonly<{ configName: string; error: unknown }>;

async function takeSnapshot(ports: CheckPorts): Promise<CheckSnapshot> {
    return {
        now: new Date(ports.now()),
        pending: await ports.refreshJobs.pending(),
        livePostIds: await ports.livePosts.all(),
        handovers: await ports.livePosts.handovers(),
        endings: await ports.livePosts.endings(),
    };
}

/** The log line for a refresh the check requests, and whether it reports something that should not happen. */
function describeFinding(configName: string, finding: CheckFinding): Readonly<{ line: string; anomaly: boolean }> {
    const requested = `Requested a refresh of thread config ${configName}`;
    switch (finding.kind) {
        case "stuck":
            return {
                line: `The refresh of thread config ${configName} due at ${finding.stuckAt.toISOString()} has not run, so the refresh check replaced it.`,
                anomaly: true,
            };
        case "missing":
            return { line: `${requested}: no refresh of it was pending.`, anomaly: true };
        case "unapplied":
            return {
                line: `${requested}: its stored thread config was never applied, and no refresh of it was due.`,
                anomaly: true,
            };
        case "unfinished handover":
            return { line: `${requested}: its handover is unfinished, and no retry of it was pending.`, anomaly: true };
        case "unfinished ending":
            return { line: `${requested}: its ending is unfinished, and no retry of it was pending.`, anomaly: true };
        case "no live post":
            return { line: `${requested}: it has no live post.`, anomaly: false };
    }
}

/** When each of the thread config's pending refreshes is due. */
function pendingRunTimesOf(configName: string, snapshot: CheckSnapshot): Date[] {
    return snapshot.pending
        .filter((refresh: PendingRefresh): boolean => refresh.configName === configName)
        .map((refresh: PendingRefresh): Date => refresh.runAt);
}

/** What the check reads of the thread config, by its lifecycle: its applied version only while it runs. */
async function readSubject(config: ThreadConfig, snapshot: CheckSnapshot, ports: CheckPorts): Promise<CheckSubject> {
    const hasLivePost = Object.hasOwn(snapshot.livePostIds, config.name);
    const hasUnfinishedEnding = Object.hasOwn(snapshot.endings, config.name);
    const pendingRunTimes = pendingRunTimesOf(config.name, snapshot);
    const lifecycle = lifecycleOf(config);
    if (lifecycle !== "running") {
        return { lifecycle, state: { hasLivePost, hasUnfinishedEnding, pendingRunTimes } };
    }

    return {
        lifecycle,
        state: {
            applied: await ports.appliedThreadConfigs.matches(config),
            hasLivePost,
            hasUnfinishedHandover: Object.hasOwn(snapshot.handovers, config.name),
            hasUnfinishedEnding,
            hasDueTime: hasDueTime(config),
            pendingRunTimes,
        },
    };
}

/** Why the check requests the thread config's refresh, if it does, by the rule its lifecycle sets. */
async function findFinding(
    config: ThreadConfig,
    snapshot: CheckSnapshot,
    ports: CheckPorts,
): Promise<CheckFinding | undefined> {
    return findSubjectCheckFinding(await readSubject(config, snapshot, ports), snapshot.now);
}

async function restoreCap(config: ThreadConfig, snapshot: CheckSnapshot, ports: CheckPorts): Promise<void> {
    const postId = snapshot.livePostIds[config.name];
    if (
        typeof postId === "string" &&
        config.enabled &&
        config.maxComments != null &&
        (await ports.livePosts.getCommentCap(postId)) !== config.maxComments
    ) {
        await ports.livePosts.storeCommentCap(postId, config.maxComments);
    }
}
async function checkSchedule(config: ThreadConfig, snapshot: CheckSnapshot, ports: CheckPorts): Promise<void> {
    await restoreCap(config, snapshot, ports);
    const finding = await findFinding(config, snapshot, ports);
    if (finding === undefined) {
        return;
    }

    await requestThreadRefresh(config.name, ports);
    const { line, anomaly } = describeFinding(config.name, finding);
    if (anomaly) {
        console.error(line);
    } else {
        console.log(line);
    }
}

async function reviewInterrupted(name: string, ports: CheckPorts): Promise<void> {
    if (!(await ports.threadLocks.tryLock(name))) {
        return;
    }
    try {
        if (uncertain(await ports.journal.read(name))) {
            await reportInterruptedWrite(ports, name, CHECK_REDDIT);
        }
    } finally {
        await ports.threadLocks.unlock(name);
    }
}

async function checkHeld(name: string, snapshot: CheckSnapshot, ports: CheckPorts): Promise<boolean> {
    const state = await ports.journal.window(name);
    if (!state.held) {
        return false;
    }
    const until = publicationDeadline(state, ports.now());
    if (until === undefined) {
        await requestThreadRefresh(name, ports);
    } else if (!pendingRunTimesOf(name, snapshot).some((at: Date): boolean => at.getTime() === until.getTime())) {
        await scheduleNextRefresh(name, ports);
    }
    return true;
}

async function checkThread(config: ThreadConfig, snapshot: CheckSnapshot, ports: CheckPorts): Promise<void> {
    const write = await ports.journal.read(config.name);
    if (uncertain(write)) {
        await reviewInterrupted(config.name, ports);
        return;
    }
    if (write !== undefined || (!config.enabled && Object.hasOwn(snapshot.handovers, config.name))) {
        await requestThreadRefresh(config.name, ports);
        return;
    }
    if (
        !config.enabled ||
        Object.hasOwn(snapshot.handovers, config.name) ||
        !(await checkHeld(config.name, snapshot, ports))
    ) {
        await checkSchedule(config, snapshot, ports);
    }
}

/** Checks one thread config; a failure is logged and returned, so it cannot stop the others. */
async function checkIsolated(
    config: ThreadConfig,
    snapshot: CheckSnapshot,
    ports: CheckPorts,
): Promise<ThreadCheckFailure | undefined> {
    try {
        await checkThread(config, snapshot, ports);
        return undefined;
    } catch (error: unknown) {
        console.error(`The refresh check could not check thread config ${config.name}:`, error);
        return { configName: config.name, error };
    }
}

function describeCheckFailures(failures: readonly ThreadCheckFailure[]): Error {
    const details = failures.map((failure): string => `${failure.configName}: ${describeFailure(failure.error)}`);
    const subject = failures.length === 1 ? "thread config" : "thread configs";
    return new Error(`Could not check ${subject} ${details.join("; ")}`, { cause: failures[0]?.error });
}

/** What refreshes due at one time are for: named thread configs, and every one for a job from before the upgrade. */
function describeTargets(refreshes: readonly PendingRefresh[]): string {
    const configNames = refreshes.flatMap((refresh: PendingRefresh): string[] =>
        refresh.configName === undefined ? [] : [refresh.configName],
    );
    return [
        ...(configNames.length > 0 ? [describeThreadConfigs(configNames)] : []),
        ...(configNames.length < refreshes.length ? ["every thread config"] : []),
    ].join(" and ");
}

/** Every pending refresh in one line, grouped by when each is due: what monitoring reads every hour. */
function describePendingRefreshes(pending: readonly PendingRefresh[]): string {
    if (pending.length === 0) {
        return "No refreshes are pending.";
    }

    const groups = [...Map.groupBy(pending, (refresh: PendingRefresh): string => refresh.runAt.toISOString())].map(
        ([at, refreshes]: readonly [string, readonly PendingRefresh[]]): string =>
            `${at} for ${describeTargets(refreshes)}`,
    );
    return `Next refreshes: ${groups.join("; ")}.`;
}

/**
 * The hourly refresh check: each running thread config has the refresh it needs pending and on time, each ended one
 * the refresh that finishes its ending while any is left, deleted thread configs are forgotten, then every pending
 * refresh is restated in the log. One thread config's failure does
 * not stop the check of the others; the check then fails, naming it. A failure alerts moderators; a successful check
 * lets the next alert of its kind be sent.
 */
export async function checkRefreshes(ports: CheckPorts): Promise<void> {
    await alertingOnRefreshFailure(ports, async (): Promise<void> => {
        const snapshot = await takeSnapshot(ports);
        const stored = await ports.threadConfigs();
        const configs = [
            ...inRefreshOrder(stored),
            ...stored.filter((config): boolean => lifecycleOf(config) !== "running"),
        ];
        const results = await Promise.all(
            configs.map(
                async (config): Promise<ThreadCheckFailure | undefined> => await checkIsolated(config, snapshot, ports),
            ),
        );
        const failures = results.filter((result): result is ThreadCheckFailure => result !== undefined);
        await forgetRemovedThreadConfigs(ports);
        console.log(describePendingRefreshes(await ports.refreshJobs.pending()));
        if (failures.length > 0) {
            throw describeCheckFailures(failures);
        }
    });
    await ports.refreshFailureAlert.release();
}

/** The warning for the hourly runs missed since `previous`: how many, and when the first and the last were due. */
function describeMissed(previous: Date, missed: Readonly<{ count: number; first: Date; last: Date }>): string {
    const runs = missed.count === 1 ? "1 hourly run" : `${String(missed.count)} hourly runs`;
    const dueAt =
        missed.count === 1
            ? missed.first.toISOString()
            : `${missed.first.toISOString()} to ${missed.last.toISOString()}`;
    return `The refresh check missed ${runs} since its previous run at ${previous.toISOString()}: due about ${dueAt}.`;
}

/**
 * Records this run of the refresh check, before it does anything else, so stored state shows each run even when the log
 * stream drops its lines, and warns of the hourly runs it missed since the run before. The record keeps the last eight
 * days, enough for a 7-day soak.
 */
export async function recordRefreshCheckRun(ports: Pick<RotationPorts, "refreshCheckRuns">, now: Date): Promise<void> {
    const previous = (await ports.refreshCheckRuns.list()).at(-1);
    await ports.refreshCheckRuns.record(now, subDays(now, CHECK_RUNS_KEPT_DAYS));
    if (previous === undefined) {
        return;
    }

    const missed = findMissedChecks([previous, now]);
    const [first] = missed;
    const last = missed.at(-1);
    if (first !== undefined && last !== undefined) {
        console.warn(describeMissed(previous, { count: missed.length, first, last }));
    }
}
