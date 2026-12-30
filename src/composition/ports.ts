import { randomUUID } from "node:crypto";
import { redditModerators } from "../access/adapters/redditModerators.js";
import type { AccessPorts } from "../access/index.js";
import { addChangeInTransaction, redisChangeHistory } from "../changes/adapters/redisChangeHistory.js";
import type { ChangeHistoryStore } from "../changes/index.js";
import { redisBackupState } from "../configuration/adapters/redisBackupState.js";
import {
    redisConfigStore,
    redisRetirementRecord,
    redisThreadConfigStore,
} from "../configuration/adapters/redisConfigStore.js";
import { redisMigrationLog } from "../configuration/adapters/redisMigrationLog.js";
import { schedulerBackupJobs } from "../configuration/adapters/schedulerBackupJobs.js";
import { wikiBackupPage } from "../configuration/adapters/wikiBackupPage.js";
import { wikiConfigPage } from "../configuration/adapters/wikiConfigPage.js";
import { changeThreadConfigs, getThreadConfigs } from "../configuration/index.js";
import type {
    ChangeOutcome,
    ChangeRequest,
    ConfigReadPorts,
    ConfigurationPorts,
    ThreadConfig,
    ThreadRefreshes,
} from "../configuration/index.js";
import { redditHighlights } from "../highlights/adapters/redditHighlights.js";
import { redisHighlightLock } from "../highlights/adapters/redisHighlightLock.js";
import type { HighlightsPorts, ThreadNameOf } from "../highlights/index.js";
import { redisUpgradeLock } from "../maintenance/adapters/redisUpgradeLock.js";
import type { Maintenance } from "../maintenance/index.js";
import { modmailNotifier } from "../notifications/adapters/modmail.js";
import { redisAlertLatch } from "../notifications/adapters/redisAlertLatch.js";
import type { AlertLatch } from "../notifications/index.js";
import { redditPosts } from "../rotation/adapters/redditPosts.js";
import { redisAppliedThreadConfigs } from "../rotation/adapters/redisAppliedThreadConfigs.js";
import { POST_CLAIM_KEYS, redisLivePosts } from "../rotation/adapters/redisLivePosts.js";
import { redisRefreshCheckRuns } from "../rotation/adapters/redisRefreshCheckRuns.js";
import { redisRefreshStatus } from "../rotation/adapters/redisRefreshStatus.js";
import { redisRetiredRefreshRecords } from "../rotation/adapters/redisRetiredRefreshRecords.js";
import { redisThreadLocks } from "../rotation/adapters/redisThreadLocks.js";
import { PENDING_WRITES, redisWriteJournal } from "../rotation/adapters/redisWriteJournal.js";
import { schedulerRefreshJobs } from "../rotation/adapters/schedulerRefreshJobs.js";
import {
    dropOwnText,
    forgetDeletedThreads,
    holdLivePostLock,
    matchesLivePost,
    pendingWriteNames,
    requestRefreshOf,
    pauseRefreshes,
} from "../rotation/index.js";
import type { RotationPorts } from "../rotation/index.js";
import type {
    ModeratorsContext,
    ConfigReadContext,
    ChangesContext,
    ManagementContext,
    RotationContext,
    HighlightsContext,
    ConfigurationContext,
    DevvitContext,
} from "./contexts.js";

export type {
    ModeratorsContext,
    ConfigReadContext,
    ChangesContext,
    ConfigurationContext,
    ManagementContext,
    RotationContext,
    HighlightsContext,
    DevvitContext,
};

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

export function upgradeLock(context: RotationContext): Maintenance["claimUpgrade"] {
    return redisUpgradeLock(context.redis);
}

export function accessPorts(context: ModeratorsContext): AccessPorts {
    return redditModerators(context);
}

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

/** What a saved change asks of rotation, wired to rotation's use cases. */
function threadRefreshesOver(rotation: RotationPorts): ThreadRefreshes {
    return {
        matchesLivePost: async (name: string, postId: string | null): Promise<boolean> =>
            await matchesLivePost(name, postId, rotation),
        pendingWrites: async (): Promise<readonly string[]> => await pendingWriteNames(rotation),
        request: async (configName: string, reason: string): Promise<void> => {
            await requestRefreshOf(configName, reason, rotation);
        },
        stop: async (configName: string): Promise<void> => {
            await pauseRefreshes(configName, rotation);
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
        now: (): Date => new Date(),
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
        threadConfigStore: redisThreadConfigStore(context.redis, addChangeInTransaction, {
            always: [PENDING_WRITES],
            livePost: POST_CLAIM_KEYS,
        }),
        threadRefreshes,
        tooManyRunningAlert: redisAlertLatch(context.redis, TOO_MANY_RUNNING_ALERT_KEY),
    };
}

export function rotationPorts(context: RotationContext): RotationPorts {
    const configRead = configReadPorts(context);
    const ports: RotationPorts = {
        appliedThreadConfigs: redisAppliedThreadConfigs(context.redis),
        changeHistory: changesPorts(context),
        highlights: redditHighlights(context),
        highlightLock: redisHighlightLock(context.redis),
        livePosts: redisLivePosts(context.redis),
        now: (): number => Date.now(),
        nextAttempt: (): string => randomUUID(),
        journal: redisWriteJournal(context.redis),
        notifyModerators: configRead.notifyModerators,
        posts: redditPosts(context),
        refreshCheckRuns: redisRefreshCheckRuns(context.redis),
        refreshFailureAlert: redisAlertLatch(context.redis, REFRESH_FAILURE_ALERT_KEY),
        refreshJobs: schedulerRefreshJobs(context.scheduler, context.currentRefresh),
        refreshStatus: redisRefreshStatus(context.redis),
        retiredRefreshRecords: redisRetiredRefreshRecords(context.redis),
        // Built when called: the change path's ports hold rotation ports of their own, for the refreshes it requests.
        threadConfigChanges: async (request: ChangeRequest): Promise<ChangeOutcome> =>
            await changeThreadConfigs(request, configurationPortsOver(context, threadRefreshesOver(ports))),
        threadConfigs: async (): Promise<readonly ThreadConfig[]> => await getThreadConfigs(configRead),
        threadFailureAlert: (configName: string): AlertLatch =>
            redisAlertLatch(context.redis, `${THREAD_FAILURE_ALERT_KEY_PREFIX}${configName}`),
        threadLocks: redisThreadLocks(context.redis),
    };
    return ports;
}

export function configurationPorts(
    context: ManagementContext,
    rotation: RotationPorts = rotationPorts(context),
): ConfigurationPorts {
    return configurationPortsOver(context, threadRefreshesOver(rotation));
}

export function managedLookup(context: HighlightsContext): Readonly<{
    livePosts: Pick<RotationPorts["livePosts"], "all">;
    threadConfigs: RotationPorts["threadConfigs"];
}> {
    const live = redisLivePosts(context.redis);
    const store = redisConfigStore(context.redis);
    return {
        livePosts: { all: live.all },
        threadConfigs: async (): Promise<readonly ThreadConfig[]> => (await store.readConfigs()) ?? [],
    };
}

export function highlightsPorts(context: HighlightsContext): HighlightsPorts {
    const rotation = { livePosts: redisLivePosts(context.redis), threadLocks: redisThreadLocks(context.redis) };
    return {
        highlights: redditHighlights(context),
        highlightLock: redisHighlightLock(context.redis),
        changeHistory: changesPorts(context),
        managedPostLock: async <Result>(
            postId: string,
            run: (threadNameOf: ThreadNameOf) => Promise<Result>,
        ): Promise<Readonly<{ kind: "busy" }> | Readonly<{ kind: "ran"; result: Result }>> =>
            await holdLivePostLock(postId, run, rotation),
    };
}
