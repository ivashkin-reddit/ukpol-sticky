import { reddit, redis, scheduler } from "@devvit/web/server";
import type { ScheduledCronJob, ScheduledJob } from "@devvit/web/server";
import { vi } from "vitest";
import type { RotationContext } from "../../src/composition/index.js";
import { BACKUP_JOB_NAME } from "../../src/configuration/adapters/schedulerBackupJobs.js";
import { REFRESH_CHECK_JOB_NAME, REFRESH_JOB_NAME } from "../../src/rotation/adapters/schedulerRefreshJobs.js";
import type { ManagedPost } from "../../src/rotation/index.js";
import { harnessPost, harnessSubreddit } from "./harnessHighlights.js";
import { harnessComment } from "./harnessModeration.js";
import { createWiki } from "./harnessWiki.js";

/** createDevvitTest()'s default subreddit, app and user, as its request context names them. */
export const TEST_SUBREDDIT_ID = "t5_testsub";
export const TEST_SUBREDDIT_NAME = "testsub";
export const TEST_APP_SLUG = "test-app";
export const TEST_USER_ID = "t2_testuser";

/**
 * Devvit's in-memory test harness, as the composition root builds rotation ports from it, with stand-ins for the
 * highlight calls the harness does not implement (see harnessHighlights.ts), and an empty wiki of its own: rotation
 * stores the endings it makes on its own through the change path, which writes the backup page.
 */
export const HARNESS_CONTEXT: RotationContext = {
    reddit: {
        modMail: reddit.modMail,
        getCommentById: harnessComment,
        getCurrentSubreddit: harnessSubreddit,
        getPostById: harnessPost,
        submitPost: async (options: Parameters<RotationContext["reddit"]["submitPost"]>[0]): Promise<ManagedPost> =>
            await reddit.submitPost(options),
        ...createWiki(undefined).wiki,
    },
    redis,
    scheduler,
    subredditId: TEST_SUBREDDIT_ID,
    subredditName: TEST_SUBREDDIT_NAME,
};

export function isRefreshJob(job: Readonly<{ name: string }>): job is ScheduledJob {
    return "runAt" in job && job.name === REFRESH_JOB_NAME;
}

export async function listRefreshJobs(): Promise<ScheduledJob[]> {
    return (await scheduler.listJobs()).filter(isRefreshJob);
}

/** The backup page's jobs pending, which a change requests and the harness never runs on its own. */
export async function listBackupJobs(): Promise<ScheduledJob[]> {
    return (await scheduler.listJobs()).filter(
        (job: Readonly<{ name: string }>): job is ScheduledJob => "runAt" in job && job.name === BACKUP_JOB_NAME,
    );
}

function isRefreshCheck(job: Readonly<{ name: string }>): job is ScheduledCronJob {
    return "cron" in job && job.name === REFRESH_CHECK_JOB_NAME;
}

/** The cron schedule of each hourly refresh check the scheduler holds. */
export async function listRefreshCheckCrons(): Promise<string[]> {
    return (await scheduler.listJobs())
        .filter(isRefreshCheck)
        .map(({ cron }: Readonly<{ cron: string }>): string => cron);
}

/** Submits a post through the harness as if at `isoTime`; the clock must already be faked. Returns the post ID. */
export async function submitPostAt(isoTime: string, title: string, text: string): Promise<string> {
    vi.setSystemTime(new Date(isoTime));
    const post = await reddit.submitPost({ subredditName: TEST_SUBREDDIT_NAME, title, text });
    return post.id;
}
