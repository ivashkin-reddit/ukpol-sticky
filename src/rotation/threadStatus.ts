import { getPin, isOneOff, lifecycleOf } from "../configuration/index.js";
import type { Pin, ThreadConfig, ThreadLifecycle } from "../configuration/index.js";
import { slotOf } from "../highlights/index.js";
import type { Highlight } from "../highlights/index.js";
import { findMissedChecks } from "./domain/refreshRules.js";
import { findAttentionReasons, putFirst } from "./domain/statusRules.js";
import type { AttentionReason } from "./domain/statusRules.js";
import type { Ending, Handover, OwnTextRecord, PendingRefresh, RefreshStatus, RotationPorts } from "./ports.js";
import { inRefreshOrder } from "./threadConfigOrder.js";
import { hasDueTime } from "./triggers.js";

export type StatusPorts = Pick<
    RotationPorts,
    "appliedThreadConfigs" | "highlights" | "livePosts" | "posts" | "refreshCheckRuns" | "refreshJobs" | "refreshStatus"
>;

/** A thread config's live post as the status shows it. */
export type LivePostStatus =
    | Readonly<{
          kind: "readable";
          id: string;
          title: string;
          /** Its slot in the highlights; undefined when it is not pinned. */
          slot: number | undefined;
          createdAt: Date;
          comments: number;
          /** The comment cap stored for the post, the one rotation enforces; undefined when none is stored. */
          commentCap: number | undefined;
      }>
    | Readonly<{ kind: "none" }>
    | Readonly<{ kind: "unreadable"; postId: string }>;

/** A managed thread whose status was read. */
export interface ReadableThreadStatus {
    readonly kind: "readable";
    readonly configName: string;
    /**
     * Whether it runs; a paused thread keeps its live post but is neither refreshed nor rotated, and an ended one has
     * had its live post ended.
     */
    readonly lifecycle: ThreadLifecycle;
    /** Whether it ends at its next rotation trigger instead of rotating. */
    readonly sunset: boolean;
    /** Whether it is a one-off thread, whose live post is never replaced. */
    readonly oneOff: boolean;
    /** Whether its live post is due by time: a schedule, or a one-off thread's age limit. */
    readonly hasDueTime: boolean;
    /** Where its thread config pins its live posts. */
    readonly pin: Pin;
    readonly livePost: LivePostStatus;
    /** The live post's own text, which refreshes keep until it rotates; undefined when it has none. */
    readonly ownText: OwnTextRecord | undefined;
    readonly refreshStatus: RefreshStatus;
    /** Its unfinished handover, if one is unfinished. */
    readonly handover: Handover | undefined;
    /** A recorded ending can still be pending after the thread was paused or started again. */
    readonly endingPostId?: string;
    /** Why it needs attention; empty when it does not. */
    readonly attention: readonly AttentionReason[];
}

/** A managed thread, as the status shows it: its status, or that its status could not be read. */
export type ThreadStatus = ReadableThreadStatus | Readonly<{ kind: "unreadable"; configName: string }>;

/** What the hourly refresh check's record of its runs holds. */
export interface CheckRunsRecord {
    readonly first: Date;
    readonly last: Date;
    /** The hourly runs it missed between the runs recorded, oldest first. */
    readonly missed: readonly Date[];
}

/** The hourly refresh check, as the status shows it. */
export interface HourlyCheckStatus {
    readonly lastCompleted?: Date;
    readonly scheduled: boolean;
    /** Undefined before its first recorded run. */
    readonly runs: CheckRunsRecord | undefined;
}

/** Every managed thread, and the hourly refresh check, as the status shows them. */
export interface ThreadStatuses {
    /** Those needing attention first, then the other running ones in refresh order, then the paused, then the ended. */
    readonly threads: readonly ThreadStatus[];
    readonly hourlyCheck: HourlyCheckStatus;
}

/** The thread config's live post, for opening it. */
export type LivePostLink = Readonly<{ postId: string; permalink: string }>;

/** What the status reads once, for every thread config. */
interface StatusSnapshot {
    readonly now: Date;
    readonly pending: readonly PendingRefresh[];
    readonly livePostIds: Readonly<Record<string, string>>;
    readonly handovers: Readonly<Record<string, Handover>>;
    readonly endings: Readonly<Record<string, Ending>>;
    readonly refreshStatuses: Readonly<Record<string, RefreshStatus>>;
    readonly hourlyCheck: HourlyCheckStatus;
    /** The pinned posts' IDs, in display order. */
    readonly highlightOrder: readonly string[];
}

const NO_REFRESH_STATUS: RefreshStatus = {
    lastRefresh: undefined,
    lastSuccessAt: undefined,
    nextRefreshAt: undefined,
    nextRefreshReason: undefined,
};

/** Whether the status shows the thread config as needing attention. */
export function needsAttention(status: ThreadStatus): boolean {
    return status.kind === "unreadable" || status.attention.length > 0;
}

/** The record's own value under `key`: a thread config may be named anything, "constructor" included. */
function ownValue<Value>(record: Readonly<Record<string, Value>>, key: string): Value | undefined {
    return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The check's record of runs, oldest first, as the status shows it; undefined before its first recorded run. */
function describeCheckRuns(runs: readonly Date[]): CheckRunsRecord | undefined {
    const [first] = runs;
    const last = runs.at(-1);
    return first === undefined || last === undefined ? undefined : { first, last, missed: findMissedChecks(runs) };
}

async function takeSnapshot(configNames: readonly string[], ports: StatusPorts): Promise<StatusSnapshot> {
    const [pending, livePostIds, handovers, endings, refreshStatuses, scheduled, checkRuns, lastCompleted, highlights] =
        await Promise.all([
            ports.refreshJobs.pending(),
            ports.livePosts.all(),
            ports.livePosts.handovers(),
            ports.livePosts.endings(),
            ports.refreshStatus.read(configNames),
            ports.refreshJobs.hasHourlyCheck(),
            ports.refreshCheckRuns.list(),
            ports.refreshCheckRuns.lastCompleted(),
            ports.highlights.list(),
        ]);
    const highlightOrder = highlights.map((entry: Highlight): string => entry.postId);
    const hourlyCheck = {
        ...(lastCompleted === undefined ? {} : { lastCompleted }),
        scheduled,
        runs: describeCheckRuns(checkRuns),
    };
    return { now: new Date(), pending, livePostIds, handovers, endings, refreshStatuses, hourlyCheck, highlightOrder };
}

/** The thread config's live post as Reddit shows it; one Reddit cannot give is shown as such, and logged. */
async function readLivePost(
    configName: string,
    postId: string | undefined,
    context: Readonly<{ ports: StatusPorts; highlightOrder: readonly string[] }>,
): Promise<LivePostStatus> {
    const { ports } = context;
    if (postId === undefined) {
        return { kind: "none" };
    }

    const commentCap = await ports.livePosts.getCommentCap(postId);
    try {
        const post = await ports.posts.get(postId);
        return {
            kind: "readable",
            id: post.id,
            title: post.title,
            slot: slotOf(context.highlightOrder, post.id),
            createdAt: post.createdAt,
            comments: post.numberOfComments,
            commentCap,
        };
    } catch (error: unknown) {
        console.error(`The status could not read live post ${postId} of thread config ${configName}:`, error);
        return { kind: "unreadable", postId };
    }
}

/** What the status read of one thread config, before deciding whether it needs attention. */
type ThreadFacts = Pick<
    ReadableThreadStatus,
    "endingPostId" | "handover" | "hasDueTime" | "livePost" | "refreshStatus"
>;

/**
 * A paused or ended thread can need a refresh only while an ending is unfinished. Only a running thread needs its
 * applied version checked, as in the hourly check.
 */
async function attentionOf(
    config: ThreadConfig,
    facts: ThreadFacts,
    context: Readonly<{ snapshot: StatusSnapshot; ports: StatusPorts }>,
): Promise<readonly AttentionReason[]> {
    const { snapshot } = context;
    const lifecycle = lifecycleOf(config);
    const hasUnfinishedEnding = facts.endingPostId !== undefined;
    const hasLivePost = facts.livePost.kind !== "none";
    if (!hasUnfinishedEnding && (lifecycle === "paused" || (lifecycle === "ended" && !hasLivePost))) {
        return [];
    }

    return findAttentionReasons(
        {
            applied: lifecycle === "running" && (await context.ports.appliedThreadConfigs.matches(config)),
            lifecycle,
            hasLivePost,
            hasUnfinishedHandover: facts.handover !== undefined,
            hasUnfinishedEnding,
            hasDueTime: facts.hasDueTime,
            pendingRunTimes: snapshot.pending
                .filter((refresh: PendingRefresh): boolean => refresh.configName === config.name)
                .map((refresh: PendingRefresh): Date => refresh.runAt),
            lastRefreshFailed: facts.refreshStatus.lastRefresh?.outcome === "failed",
            postReadable: facts.livePost.kind !== "unreadable",
        },
        snapshot.now,
    );
}

async function readThread(config: ThreadConfig, snapshot: StatusSnapshot, ports: StatusPorts): Promise<ThreadStatus> {
    const postId = ownValue(snapshot.livePostIds, config.name);
    const ending = ownValue(snapshot.endings, config.name);
    const [livePost, ownText] = await Promise.all([
        readLivePost(config.name, postId, { ports, highlightOrder: snapshot.highlightOrder }),
        postId === undefined ? undefined : ports.livePosts.getOwnText(postId),
    ]);
    const facts: ThreadFacts = {
        ...(ending === undefined ? {} : { endingPostId: ending.postId }),
        livePost,
        refreshStatus: ownValue(snapshot.refreshStatuses, config.name) ?? NO_REFRESH_STATUS,
        handover: ownValue(snapshot.handovers, config.name),
        hasDueTime: hasDueTime(config),
    };
    return {
        kind: "readable",
        configName: config.name,
        lifecycle: lifecycleOf(config),
        sunset: config.sunset === true,
        oneOff: isOneOff(config),
        pin: getPin(config),
        ownText,
        ...facts,
        attention: await attentionOf(config, facts, { snapshot, ports }),
    };
}

/** Reads one thread config's status; a failure is logged and shown, so it cannot hide the others. */
async function readThreadIsolated(
    config: ThreadConfig,
    snapshot: StatusSnapshot,
    ports: StatusPorts,
): Promise<ThreadStatus> {
    try {
        return await readThread(config, snapshot, ports);
    } catch (error: unknown) {
        console.error(`The status could not read thread config ${config.name}:`, error);
        return { kind: "unreadable", configName: config.name };
    }
}

/**
 * Each managed thread as the status shows it: those needing attention first, then the other running ones in refresh
 * order, then the paused ones and then the ended ones, each in list order; and the hourly refresh check, whether it is scheduled and what its record
 * of runs holds. It takes the thread configs the status read, so both halves of the status describe the same ones. It
 * only reads.
 */
export async function getThreadStatuses(configs: readonly ThreadConfig[], ports: StatusPorts): Promise<ThreadStatuses> {
    const shown = [
        ...inRefreshOrder(configs),
        ...configs.filter((config: ThreadConfig): boolean => lifecycleOf(config) === "paused"),
        ...configs.filter((config: ThreadConfig): boolean => lifecycleOf(config) === "ended"),
    ];
    const snapshot = await takeSnapshot(
        shown.map((config: ThreadConfig): string => config.name),
        ports,
    );
    const threads = await Promise.all(
        shown.map(
            async (config: ThreadConfig): Promise<ThreadStatus> => await readThreadIsolated(config, snapshot, ports),
        ),
    );
    return { threads: putFirst(threads, needsAttention), hourlyCheck: snapshot.hourlyCheck };
}

/** The thread config's live post, for opening it: its ID and permalink; undefined when it has none. */
export async function findLivePostLink(
    configName: string,
    ports: Pick<RotationPorts, "livePosts" | "posts">,
): Promise<LivePostLink | undefined> {
    const postId = await ports.livePosts.get(configName);
    if (postId === undefined) {
        return undefined;
    }

    const post = await ports.posts.get(postId);
    return { postId: post.id, permalink: post.permalink };
}
