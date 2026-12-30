import { randomUUID } from "node:crypto";
import type { SchedulerPort } from "../../platform/index.js";
import type { PendingRefresh, RefreshJobs } from "../ports.js";

// Devvit's scheduler stores these job names, and each refresh job's data, with every scheduled job in installed
// subreddits; keep them stable. devvit.json declares a task under each name. A refresh job's data names its thread
// config as `configName`. Older tasks can lack the delivery ID or even the thread name.
export const REFRESH_JOB_NAME = "RefreshStickyPosts";
export const REFRESH_CHECK_JOB_NAME = "RefreshCheck";

// Hourly, at a minute moderators are unlikely to pick as a post time, so the check rarely runs as a scheduled refresh
// starts. Cron times are UTC.
const REFRESH_CHECK_CRON = "43 * * * *";

export type RefreshScheduler = SchedulerPort<"cancelJob" | "listJobs" | "runJob">;

/** Devvit delivers the task data without the ID returned by runJob. */
export type RefreshDelivery = Readonly<{ configName?: string | undefined; deliveryId?: string | undefined }>;

/** A job as listed, with the fields this adapter reads. */
type ListedJob = Readonly<{ id: string; name: string; data?: Readonly<Record<string, unknown>> | undefined }>;

/** The thread config a refresh job refreshes, if its data names one. */
function configNameOf(job: ListedJob): string | undefined {
    const configName = job.data?.["configName"];
    return typeof configName === "string" ? configName : undefined;
}

/** Picks the refresh jobs of the thread config named `configName`, or, when undefined, those that name none. */
function isRefreshOf(configName: string | undefined): (job: ListedJob) => boolean {
    return (job: ListedJob): boolean => job.name === REFRESH_JOB_NAME && configNameOf(job) === configName;
}

/** Only cancel IDs from before the registration. Another writer can register while ours is in flight. */
async function cancelPrevious(
    scheduler: RefreshScheduler,
    previous: readonly ListedJob[],
    accepted?: string,
): Promise<void> {
    const cancellations = previous.filter((job: ListedJob): boolean => job.id !== accepted);
    const results = await Promise.allSettled(
        cancellations.map(async (job: ListedJob): Promise<void> => {
            await scheduler.cancelJob(job.id);
        }),
    );
    for (const result of results) {
        if (result.status === "rejected") {
            const reason: unknown = result.reason;
            throw reason instanceof Error ? reason : new Error("Could not cancel an old refresh.");
        }
    }
}

function isPendingRefresh<Job extends Readonly<{ name: string }>>(job: Job): job is Job & Readonly<{ runAt: Date }> {
    return job.name === REFRESH_JOB_NAME && "runAt" in job;
}

// A task can start before its runAt and remain listed during execution. An untagged delivery from an
// older build can only rule out untagged jobs for that same thread. Always retain a distinct retry.
function isCurrent(job: ListedJob, current: RefreshDelivery | undefined): boolean {
    return (
        current?.configName !== undefined &&
        configNameOf(job) === current.configName &&
        job.data?.["deliveryId"] === current.deliveryId
    );
}

async function listPending(
    scheduler: RefreshScheduler,
    current: RefreshDelivery | undefined,
): Promise<readonly PendingRefresh[]> {
    const pending = (await scheduler.listJobs())
        .filter(isPendingRefresh)
        .filter((job: ListedJob): boolean => !isCurrent(job, current))
        .map((job: ListedJob & Readonly<{ runAt: Date }>): PendingRefresh => ({
            configName: configNameOf(job),
            runAt: job.runAt,
        }));
    return pending.sort(
        (first: PendingRefresh, second: PendingRefresh): number => first.runAt.getTime() - second.runAt.getTime(),
    );
}

/** Refreshes as jobs in Devvit's scheduler, one per thread config, leaving any other jobs alone. */
export function schedulerRefreshJobs(scheduler: RefreshScheduler, current?: RefreshDelivery): RefreshJobs {
    return {
        pending: async (): Promise<readonly PendingRefresh[]> => await listPending(scheduler, current),
        replaceFor: async (configName: string, runAt: Date): Promise<void> => {
            const previous = (await scheduler.listJobs()).filter(isRefreshOf(configName));
            const jobId = await scheduler.runJob({
                name: REFRESH_JOB_NAME,
                runAt,
                data: { configName, deliveryId: randomUUID() },
            });
            console.log(
                `Scheduler accepted refresh ${jobId} for thread config ${configName} due at ${runAt.toISOString()}.`,
            );
            await cancelPrevious(scheduler, previous, jobId);
        },
        cancelFor: async (configName: string): Promise<void> => {
            await cancelPrevious(scheduler, (await scheduler.listJobs()).filter(isRefreshOf(configName)));
        },
        cancelUnassigned: async (): Promise<void> => {
            await cancelPrevious(scheduler, (await scheduler.listJobs()).filter(isRefreshOf(undefined)));
        },
        hasHourlyCheck: async (): Promise<boolean> =>
            (await scheduler.listJobs()).some(
                (job: Readonly<{ name: string }>): boolean => job.name === REFRESH_CHECK_JOB_NAME,
            ),
        startHourlyCheck: async (): Promise<void> => {
            const previous = (await scheduler.listJobs()).filter(
                (job: ListedJob): boolean => job.name === REFRESH_CHECK_JOB_NAME,
            );
            const accepted = await scheduler.runJob({ name: REFRESH_CHECK_JOB_NAME, cron: REFRESH_CHECK_CRON });
            console.log(`Scheduler accepted hourly refresh check ${accepted} at minute 43 UTC.`);
            await cancelPrevious(scheduler, previous, accepted);
        },
    };
}
