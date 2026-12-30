import type { ModeratorsContext } from "../access/adapters/redditModerators.js";
import type { ChangeHistoryRedis } from "../changes/adapters/redisChangeHistory.js";
import type { BackupStateRedis } from "../configuration/adapters/redisBackupState.js";
import type { ConfigStoreRedis } from "../configuration/adapters/redisConfigStore.js";
import type { MigrationLogRedis } from "../configuration/adapters/redisMigrationLog.js";
import type { WikiBackupPageContext } from "../configuration/adapters/wikiBackupPage.js";
import type { WikiConfigPageContext } from "../configuration/adapters/wikiConfigPage.js";
import type { RedditHighlightsContext } from "../highlights/adapters/redditHighlights.js";
import type { ModmailContext } from "../notifications/adapters/modmail.js";
import type { AlertLatchRedis } from "../notifications/adapters/redisAlertLatch.js";
import type { RedisLockClient } from "../platform/index.js";
import type { RedditPostsContext } from "../rotation/adapters/redditPosts.js";
import type { AppliedThreadConfigsRedis } from "../rotation/adapters/redisAppliedThreadConfigs.js";
import type { LivePostsRedis } from "../rotation/adapters/redisLivePosts.js";
import type { RefreshCheckRunsRedis } from "../rotation/adapters/redisRefreshCheckRuns.js";
import type { RefreshStatusRedis } from "../rotation/adapters/redisRefreshStatus.js";
import type { RetiredRefreshRecordsRedis } from "../rotation/adapters/redisRetiredRefreshRecords.js";
import type { JournalRedis } from "../rotation/adapters/redisWriteJournal.js";
import type { RefreshDelivery, RefreshScheduler } from "../rotation/adapters/schedulerRefreshJobs.js";

export type { ModeratorsContext };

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
            JournalRedis &
            RefreshCheckRunsRedis &
            RefreshStatusRedis &
            RetiredRefreshRecordsRedis &
            RedisLockClient;
        scheduler: RefreshScheduler;
        currentRefresh?: RefreshDelivery;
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

/** What a change to the thread configs uses: configuration's adapters, and rotation's for what follows it. */
export type ManagementContext = ConfigurationContext & RotationContext;

/** Pinning only needs highlights, history, configuration reads and managed post locks. */
export type HighlightsContext = RedditHighlightsContext &
    ChangesContext &
    ConfigReadContext &
    Readonly<{ redis: LivePostsRedis & RedisLockClient }>;
