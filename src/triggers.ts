import { configurationPorts, rotationPorts } from "./composition.js";
import type { ManagementContext, RotationContext } from "./composition.js";
import {
    catchUpBackup,
    checkRunningCount,
    recordEveryMigration,
    restoreFromBackup,
    retireConfigPage,
    runMigrations,
    writeBackup,
} from "./configuration/index.js";
import type { Migration } from "./configuration/index.js";
import {
    checkRefreshes,
    recordRefreshCheckRun,
    forgetDeletedPost,
    migrateRefreshRecords,
    refreshThreadConfig,
    requestEveryThreadRefresh,
    rotateIfCapReached,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
} from "./rotation/index.js";
import type { NewComment } from "./rotation/index.js";

// Each handler adapts one Devvit trigger or scheduled job to a module's use case, with ports from src/composition.ts.
// Trigger events are protobuf messages, whose string fields default to "" and number fields to 0, so an empty string or
// a 0 count means the field is missing.

export type CommentCreateEvent = Readonly<{
    author?: Readonly<{ name: string }> | undefined;
    post?: Readonly<{ id: string; numComments?: number | undefined }> | undefined;
}>;

export type PostDeleteEvent = Readonly<{ postId?: string | undefined }>;

/** A refresh job's thread config; absent for a job scheduled before refreshes were per thread config. */
export type RefreshJobEvent = Readonly<{ configName?: string | undefined }>;

// Why a refresh of every thread config is requested, as its log line ends.
const PRE_UPGRADE_JOB = "a refresh scheduled before the upgrade";

/** The migrations, in the order they run: what each upgrade still has to do to stored state. */
function migrationsFor(context: ManagementContext): readonly Migration[] {
    return [
        {
            id: "refresh-records-per-thread",
            run: async (): Promise<void> => {
                await migrateRefreshRecords(rotationPorts(context));
            },
        },
        {
            id: "retire-config-page",
            run: async (): Promise<void> => {
                await retireConfigPage(configurationPorts(context), new Date());
            },
        },
    ];
}

/** One step of the hourly check: what it does, for its log line, and the step. */
type CheckStep = readonly [string, () => Promise<unknown>];

/** Runs `step`; its failure, logged, or undefined when it succeeded. */
async function attemptStep([what, step]: CheckStep): Promise<Readonly<{ error: unknown }> | undefined> {
    try {
        const result = await step();
        if (result === "failed" || result === "unreadable") {
            throw new Error(`Hourly step could not ${what} (${result}).`);
        }
        return undefined;
    } catch (error: unknown) {
        console.error(`The refresh check could not ${what}:`, error);
        return { error };
    }
}

/** Runs each step in order, even when one before it failed, and returns the failures. */
async function runEach(steps: readonly CheckStep[]): Promise<readonly unknown[]> {
    const [next, ...rest] = steps;
    if (next === undefined) {
        return [];
    }

    const failure = await attemptStep(next);
    const later = await runEach(rest);
    return failure === undefined ? later : [failure.error, ...later];
}

/** The new comment, or undefined when it cannot count towards a comment cap. */
function getCountedComment(event: CommentCreateEvent, appSlug: string): NewComment | undefined {
    const postId = event.post?.id ?? "";
    if (postId === "") {
        console.warn("Ignoring a CommentCreate event without a post ID.");
        return undefined;
    }

    // The app's own comments (end notes on retiring live posts) never count towards a comment cap.
    return event.author?.name === appSlug ? undefined : { postId, reportedComments: event.post?.numComments ?? 0 };
}

export async function onCommentCreate(
    event: CommentCreateEvent,
    context: RotationContext & Readonly<{ appSlug: string }>,
): Promise<void> {
    const comment = getCountedComment(event, context.appSlug);
    if (comment !== undefined) {
        await rotateIfCapReached(comment, rotationPorts(context));
    }
}

export async function onPostDelete(event: PostDeleteEvent, context: RotationContext): Promise<void> {
    const postId = event.postId ?? "";
    if (postId === "") {
        console.warn("Ignoring a PostDelete event without a post ID.");
        return;
    }

    const { livePosts, changeHistory } = rotationPorts(context);
    let configName: string | undefined;
    try {
        configName = await forgetDeletedPost(postId, livePosts);
    } finally {
        // Even a failed live-post cleanup must not leave a deleted title in history.
        await changeHistory.removePostTitle(postId, configName);
    }
}

/**
 * Install: the refresh check starts first, as it recovers from any failure after it. A new installation has nothing to
 * migrate, so every migration is recorded before anything can fail; then the thread configs are restored from the
 * backup page, as after a reinstall, or the app starts with none.
 */
export async function onAppInstall(_event: unknown, context: ManagementContext): Promise<void> {
    const ports = configurationPorts(context);
    await startRefreshCheck(rotationPorts(context).refreshJobs);
    await recordEveryMigration(migrationsFor(context), ports, new Date());
    await restoreFromBackup(ports);
}

/**
 * Upgrade: the refresh check starts first; then the migrations not yet run, before scheduling: the refresh records
 * migration keeps rotation times, and a thread config stored since is unapplied, which schedules its refresh at once.
 */
export async function onAppUpgrade(_event: unknown, context: ManagementContext): Promise<void> {
    await startRefreshCheck(rotationPorts(context).refreshJobs);
    await runMigrations(migrationsFor(context), configurationPorts(context));
    await scheduleEveryThreadRefresh(rotationPorts(context));
}

/**
 * A refresh job: it refreshes the thread config it names, or, scheduled before refreshes were per thread config,
 * requests a refresh of every running thread config.
 */
export async function onRefreshJob(event: RefreshJobEvent, context: RotationContext): Promise<void> {
    const ports = rotationPorts(context);
    await (event.configName === undefined
        ? requestEveryThreadRefresh(ports, PRE_UPGRADE_JOB)
        : refreshThreadConfig(event.configName, ports));
}

/**
 * The backup page's job, requested after each change: writes the stored list to the page unless it holds it already.
 * A failure is recorded and logged by the write, and the hourly check retries it.
 */
export async function onBackupJob(_event: unknown, context: ManagementContext): Promise<void> {
    await writeBackup(configurationPorts(context), new Date());
}

/**
 * The hourly check: its run recorded first, then any unfinished migration, each running thread config's refresh
 * pending and on time, the backup page caught up, and the count of running threads checked against the limit. One step
 * failing does not stop the others; the check then fails, so the failure is logged.
 */
export async function onRefreshCheck(_event: unknown, context: ManagementContext): Promise<void> {
    const ports = configurationPorts(context);
    const failures = await runEach([
        [
            "record its run",
            async (): Promise<void> => {
                await recordRefreshCheckRun(rotationPorts(context), new Date());
            },
        ],
        ["finish the upgrade", async (): Promise<unknown> => await runMigrations(migrationsFor(context), ports)],
        [
            "check the refreshes",
            async (): Promise<void> => {
                await checkRefreshes(rotationPorts(context));
            },
        ],
        ["catch up the backup page", async (): Promise<unknown> => await catchUpBackup(ports, new Date())],
        [
            "check the number of running threads",
            async (): Promise<void> => {
                await checkRunningCount(ports);
            },
        ],
    ]);
    if (failures.length > 0) {
        throw new AggregateError(failures, `The refresh check failed in ${String(failures.length)} of its steps.`);
    }
    await rotationPorts(context).refreshCheckRuns.complete(new Date());
}
