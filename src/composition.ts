import { addChangeInTransaction, redisChangeHistory } from "./changes/adapters/redisChangeHistory.js";
import type { ChangeHistoryRedis } from "./changes/adapters/redisChangeHistory.js";
import type { ChangeHistoryStore } from "./changes/index.js";
import { redisBackupState } from "./configuration/adapters/redisBackupState.js";
import type { BackupStateRedis } from "./configuration/adapters/redisBackupState.js";
import {
    redisConfigStore,
    redisRetirementRecord,
    redisThreadConfigStore,
} from "./configuration/adapters/redisConfigStore.js";
import type { ConfigStoreRedis } from "./configuration/adapters/redisConfigStore.js";
import { redisMigrationLog } from "./configuration/adapters/redisMigrationLog.js";
import type { MigrationLogRedis } from "./configuration/adapters/redisMigrationLog.js";
import { schedulerBackupJobs } from "./configuration/adapters/schedulerBackupJobs.js";
import { wikiBackupPage } from "./configuration/adapters/wikiBackupPage.js";
import type { WikiBackupPageContext } from "./configuration/adapters/wikiBackupPage.js";
import { wikiConfigPage } from "./configuration/adapters/wikiConfigPage.js";
import type { WikiConfigPageContext } from "./configuration/adapters/wikiConfigPage.js";
import { changeThreadConfigs, getThreadConfigs } from "./configuration/index.js";
import type {
    ChangeOutcome,
    ChangeRequest,
    ConfigReadPorts,
    ConfigurationPorts,
    ThreadConfig,
    ThreadRefreshes,
} from "./configuration/index.js";
import { redditHighlights } from "./highlights/adapters/redditHighlights.js";
import type { RedditHighlightsContext } from "./highlights/adapters/redditHighlights.js";
import type { HighlightsPorts, ThreadNameOf } from "./highlights/index.js";
import type { ModeratorsContext } from "./moderators.js";
import { modmailNotifier } from "./notifications/adapters/modmail.js";
import type { ModmailContext } from "./notifications/adapters/modmail.js";
import { redisAlertLatch } from "./notifications/adapters/redisAlertLatch.js";
import type { AlertLatchRedis } from "./notifications/adapters/redisAlertLatch.js";
import type { AlertLatch } from "./notifications/index.js";
import { redditPosts } from "./rotation/adapters/redditPosts.js";
import type { RedditPostsContext } from "./rotation/adapters/redditPosts.js";
import { redisAppliedThreadConfigs } from "./rotation/adapters/redisAppliedThreadConfigs.js";
import type { AppliedThreadConfigsRedis } from "./rotation/adapters/redisAppliedThreadConfigs.js";
import { redisLivePosts } from "./rotation/adapters/redisLivePosts.js";
import type { LivePostsRedis } from "./rotation/adapters/redisLivePosts.js";
import { redisRefreshCheckRuns } from "./rotation/adapters/redisRefreshCheckRuns.js";
import type { RefreshCheckRunsRedis } from "./rotation/adapters/redisRefreshCheckRuns.js";
import { redisRefreshStatus } from "./rotation/adapters/redisRefreshStatus.js";
import type { RefreshStatusRedis } from "./rotation/adapters/redisRefreshStatus.js";
import { redisRetiredRefreshRecords } from "./rotation/adapters/redisRetiredRefreshRecords.js";
import type { RetiredRefreshRecordsRedis } from "./rotation/adapters/redisRetiredRefreshRecords.js";
import { redisThreadLocks } from "./rotation/adapters/redisThreadLocks.js";
import type { ThreadLocksRedis } from "./rotation/adapters/redisThreadLocks.js";
import { PENDING_WRITES, redisWriteJournal } from "./rotation/adapters/redisWriteJournal.js";
import { schedulerRefreshJobs } from "./rotation/adapters/schedulerRefreshJobs.js";
import type { RefreshScheduler } from "./rotation/adapters/schedulerRefreshJobs.js";
import {
    dropOwnText,
    forgetDeletedThreads,
    holdLivePostLock,
    requestRefreshOf,
    stopRefreshing,
} from "./rotation/index.js";
import type { RotationPorts } from "./rotation/index.js";

// The only code that builds adapters: each function turns the Devvit context a handler receives into the ports a
// module's use cases take. Devvit's trigger and job contexts satisfy these context types.

// Live state in every installed subreddit, so these keys stay stable: each holds the claim on one alert's latch.
const UNREADABLE_CONFIG_ALERT_KEY = "UnreadableConfigAlertSent";
const REFRESH_FAILURE_ALERT_KEY = "RefreshFailureAlertSent";
const BACKUP_FAILURE_ALERT_KEY = "BackupFailureAlertSent";
const TOO_MANY_RUNNING_ALERT_KEY = "TooManyRunningAlertSent";
const RESTORE_FAILURE_ALERT_KEY = "RestoreFailureAlertSent";
const MIGRATION_FAILURE_ALERT_KEY = "MigrationFailureAlertSent";
// One per thread config: the latch of the alert about its failed refreshes.
const THREAD_FAILURE_ALERT_KEY_PREFIX = "RefreshFailureAlertSent:";

export type ConfigReadContext = ModmailContext & Readonly<{ redis: AlertLatchRedis & ConfigStoreRedis }>;

export type ChangesContext = Readonly<{ redis: ChangeHistoryRedis }>;

export type ConfigurationContext = ChangesContext &
    ConfigReadContext &
    WikiBackupPageContext &
    WikiConfigPageContext &
    Readonly<{ redis: BackupStateRedis & MigrationLogRedis }>;

/** Rotation saves the endings it makes on its own through the change path, so its context includes configuration's. */
export type RotationContext = ConfigurationContext &
    RedditHighlightsContext &
    RedditPostsContext &
    Readonly<{
        redis: AppliedThreadConfigsRedis &
            LivePostsRedis &
            RefreshCheckRunsRedis &
            RefreshStatusRedis &
            RetiredRefreshRecordsRedis &
            ThreadLocksRedis;
        scheduler: RefreshScheduler;
    }>;

/**
 * Everything a handler receives: Devvit's clients for the request's installation, its subreddit, the app's slug, and,
 * for a request from Reddit's UI, who made it.
 */
export type DevvitContext = ChangesContext &
    ConfigurationContext &
    ModeratorsContext &
    RotationContext &
    Readonly<{ appSlug: string }>;

export function changesPorts(context: ChangesContext): ChangeHistoryStore {
    return redisChangeHistory(context.redis);
}

export function configReadPorts(context: ConfigReadContext): ConfigReadPorts {
    return {
        notifyModerators: modmailNotifier(context),
        store: redisConfigStore(context.redis),
        unreadableAlert: redisAlertLatch(context.redis, UNREADABLE_CONFIG_ALERT_KEY),
    };
}

/** What a change to the thread configs uses: configuration's adapters, and rotation's for what follows it. */
export type ManagementContext = ConfigurationContext & RotationContext;

/** What a saved change asks of rotation, wired to rotation's use cases. */
function threadRefreshesOver(rotation: RotationPorts): ThreadRefreshes {
    return {
        pendingWrites: async (): Promise<readonly string[]> => Object.keys(await rotation.journal.all()),
        request: async (configName: string, reason: string): Promise<void> => {
            await requestRefreshOf(configName, reason, rotation);
        },
        stop: async (configName: string): Promise<void> => {
            await stopRefreshing(configName, rotation);
        },
        forget: async (configNames: readonly string[]): Promise<void> => {
            await forgetDeletedThreads(configNames, rotation);
        },
        dropOwnText: async (configName: string): Promise<void> => {
            await dropOwnText(configName, rotation);
        },
    };
}

/** Configuration's ports over `context`, with `threadRefreshes` for what a saved change asks of rotation. */
function configurationPortsOver(context: ManagementContext, threadRefreshes: ThreadRefreshes): ConfigurationPorts {
    return {
        ...configReadPorts(context),
        backupFailureAlert: redisAlertLatch(context.redis, BACKUP_FAILURE_ALERT_KEY),
        backupPage: wikiBackupPage(context),
        backupState: redisBackupState(context.redis),
        backupWrites: schedulerBackupJobs(context.scheduler),
        changeHistory: changesPorts(context),
        page: wikiConfigPage(context),
        migrationFailureAlert: redisAlertLatch(context.redis, MIGRATION_FAILURE_ALERT_KEY),
        migrationLog: redisMigrationLog(context.redis),
        restoreFailureAlert: redisAlertLatch(context.redis, RESTORE_FAILURE_ALERT_KEY),
        retirement: redisRetirementRecord(context.redis, addChangeInTransaction),
        threadConfigStore: redisThreadConfigStore(context.redis, addChangeInTransaction, [PENDING_WRITES]),
        threadRefreshes,
        tooManyRunningAlert: redisAlertLatch(context.redis, TOO_MANY_RUNNING_ALERT_KEY),
    };
}

export function rotationPorts(context: RotationContext): RotationPorts {
    const configRead = configReadPorts(context);
    return {
        appliedThreadConfigs: redisAppliedThreadConfigs(context.redis),
        changeHistory: changesPorts(context),
        highlights: redditHighlights(context),
        livePosts: redisLivePosts(context.redis),
        journal: redisWriteJournal(context.redis),
        notifyModerators: configRead.notifyModerators,
        posts: redditPosts(context),
        refreshCheckRuns: redisRefreshCheckRuns(context.redis),
        refreshFailureAlert: redisAlertLatch(context.redis, REFRESH_FAILURE_ALERT_KEY),
        refreshJobs: schedulerRefreshJobs(context.scheduler),
        refreshStatus: redisRefreshStatus(context.redis),
        retiredRefreshRecords: redisRetiredRefreshRecords(context.redis),
        // Built when called: the change path's ports hold rotation ports of their own, for the refreshes it requests.
        threadConfigChanges: async (request: ChangeRequest): Promise<ChangeOutcome> =>
            await changeThreadConfigs(
                request,
                configurationPortsOver(context, threadRefreshesOver(rotationPorts(context))),
            ),
        threadConfigs: async (): Promise<readonly ThreadConfig[]> => await getThreadConfigs(configRead),
        threadFailureAlert: (configName: string): AlertLatch =>
            redisAlertLatch(context.redis, `${THREAD_FAILURE_ALERT_KEY_PREFIX}${configName}`),
        threadLocks: redisThreadLocks(context.redis),
    };
}

export function configurationPorts(context: ManagementContext): ConfigurationPorts {
    return configurationPortsOver(context, threadRefreshesOver(rotationPorts(context)));
}

/** What "Pin to slot" uses: the highlights, the change history, and rotation's locks; RotationContext carries them all. */
export type HighlightsContext = RotationContext;

export function highlightsPorts(context: HighlightsContext): HighlightsPorts {
    const rotation = rotationPorts(context);
    return {
        highlights: rotation.highlights,
        changeHistory: rotation.changeHistory,
        managedPostLock: async <Result>(
            postId: string,
            run: (threadNameOf: ThreadNameOf) => Promise<Result>,
        ): Promise<Readonly<{ kind: "busy" }> | Readonly<{ kind: "ran"; result: Result }>> =>
            await holdLivePostLock(postId, run, rotation),
    };
}
