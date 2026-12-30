import type { SchedulerPort } from "../../platform/index.js";
import type { BackupWrites } from "../ports.js";

// Devvit's scheduler stores this job name with every job scheduled in installed subreddits; keep it stable.
// devvit.json declares a task under it.
export const BACKUP_JOB_NAME = "WriteBackupPage";

/** The backup page's write as a one-off job in Devvit's scheduler, run as soon as the scheduler can. */
export function schedulerBackupJobs(scheduler: SchedulerPort<"runJob">): BackupWrites {
    return {
        request: async (): Promise<void> => {
            await scheduler.runJob({ name: BACKUP_JOB_NAME, runAt: new Date() });
        },
    };
}
