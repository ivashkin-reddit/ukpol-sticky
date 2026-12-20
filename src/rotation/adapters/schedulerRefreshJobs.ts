import type { SchedulerPort } from "../../platform/index.js";
import type { RefreshJobs } from "../ports.js";

// Devvit's scheduler stores these job names with every scheduled job in installed subreddits; keep them stable.
// src/main.ts registers a handler under each.
export const REFRESH_JOB_NAME = "RefreshStickyPosts";
export const REFRESH_CHECK_JOB_NAME = "RefreshCheck";

// Hourly, at a minute moderators are unlikely to pick as a post time, so the check rarely runs as a scheduled refresh
// starts. Cron times are UTC.
const REFRESH_CHECK_CRON = "43 * * * *";

export type RefreshScheduler = SchedulerPort<"cancelJob" | "listJobs" | "runJob">;

type JobIdentity = Readonly<{ id: string; name: string }>;

function idsNamed(jobs: readonly JobIdentity[], name: string): string[] {
    return jobs.filter((job: JobIdentity): boolean => job.name === name).map((job: JobIdentity): string => job.id);
}

async function cancelJobs(scheduler: RefreshScheduler, ids: readonly string[], keepJobId?: string): Promise<void> {
    await Promise.all(
        ids
            .filter((id: string): boolean => id !== keepJobId)
            .map(async (id: string): Promise<void> => {
                await scheduler.cancelJob(id);
            }),
    );
}

function isPendingRefresh<Job extends Readonly<{ name: string }>>(job: Job): job is Job & Readonly<{ runAt: Date }> {
    return job.name === REFRESH_JOB_NAME && "runAt" in job;
}

async function listPendingRunTimes(scheduler: RefreshScheduler): Promise<readonly Date[]> {
    const runTimes = (await scheduler.listJobs())
        .filter(isPendingRefresh)
        .map((job: Readonly<{ runAt: Date }>): Date => job.runAt);
    return runTimes.sort((first: Date, second: Date): number => first.getTime() - second.getTime());
}

/** Refreshes as jobs in Devvit's scheduler, leaving any other jobs alone. */
export function schedulerRefreshJobs(scheduler: RefreshScheduler): RefreshJobs {
    return {
        pendingRunTimes: async (): Promise<readonly Date[]> => await listPendingRunTimes(scheduler),
        replaceWith: async (runAt: Date): Promise<void> => {
            const jobId = await scheduler.runJob({ name: REFRESH_JOB_NAME, runAt });
            console.log(`Devvit accepted refresh job ${jobId} for ${runAt.toISOString()}.`);
            const ids = idsNamed(await scheduler.listJobs(), REFRESH_JOB_NAME);
            // A short-delay refresh may already be running. Absence here alone does not warrant a retry.
            if (!ids.includes(jobId)) {
                console.warn(`Devvit did not list refresh job ${jobId} immediately after accepting it.`);
            }
            await cancelJobs(scheduler, ids, jobId);
        },
        cancelAll: async (): Promise<void> => {
            await cancelJobs(scheduler, idsNamed(await scheduler.listJobs(), REFRESH_JOB_NAME));
        },
        hasHourlyCheck: async (): Promise<boolean> =>
            (await scheduler.listJobs()).some(
                (job: Readonly<{ name: string }>): boolean => job.name === REFRESH_CHECK_JOB_NAME,
            ),
        startHourlyCheck: async (): Promise<void> => {
            const jobs = await scheduler.listJobs();
            const checks = idsNamed(jobs, REFRESH_CHECK_JOB_NAME);
            const refreshes = idsNamed(jobs, REFRESH_JOB_NAME);
            console.log(
                `Before starting the hourly refresh check, Devvit listed hourly checks [${checks.join(", ")}] and refresh jobs [${refreshes.join(", ")}].`,
            );
            // Keep the old check if scheduling fails. Only replace checks from the original listing.
            const jobId = await scheduler.runJob({ name: REFRESH_CHECK_JOB_NAME, cron: REFRESH_CHECK_CRON });
            console.log(`Devvit accepted hourly refresh check ${jobId} (cron ${REFRESH_CHECK_CRON} UTC).`);
            await cancelJobs(scheduler, checks, jobId);
        },
    };
}
