import type { Highlight } from "../../../highlights/index.js";
import { findMissedChecks } from "../../domain/refreshRules.js";
import type { Ending, Handover, PendingRefresh, PostReader, RefreshStatus, RotationPorts } from "../../ports.js";

export interface StatusPorts {
    readonly now: RotationPorts["now"];
    readonly refreshJobs: Pick<RotationPorts["refreshJobs"], "pending" | "hasHourlyCheck">;
    readonly livePosts: Pick<
        RotationPorts["livePosts"],
        "all" | "handovers" | "endings" | "getCommentCap" | "getOwnText"
    >;
    readonly refreshStatus: Pick<RotationPorts["refreshStatus"], "read">;
    readonly refreshCheckRuns: Pick<RotationPorts["refreshCheckRuns"], "list" | "lastCompleted">;
    readonly appliedThreadConfigs: Pick<RotationPorts["appliedThreadConfigs"], "matches">;
    readonly highlights: Pick<RotationPorts["highlights"], "list">;
    readonly journal: Pick<RotationPorts["journal"], "read" | "window">;
    readonly posts: PostReader<"id" | "title" | "numberOfComments" | "createdAt">;
}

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

/** What the status reads once, for every thread config. */
export interface StatusSnapshot {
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

/** The check's record of runs, oldest first, as the status shows it; undefined before its first recorded run. */
function describeCheckRuns(runs: readonly Date[]): CheckRunsRecord | undefined {
    const [first] = runs;
    const last = runs.at(-1);
    return first === undefined || last === undefined ? undefined : { first, last, missed: findMissedChecks(runs) };
}

export async function takeSnapshot(configNames: readonly string[], ports: StatusPorts): Promise<StatusSnapshot> {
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
    return {
        now: new Date(ports.now()),
        pending,
        livePostIds,
        handovers,
        endings,
        refreshStatuses,
        hourlyCheck,
        highlightOrder,
    };
}
