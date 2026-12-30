import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The names of the state Sticky Manager keeps in every subreddit it is installed on (AGENTS.md's Live state): Redis keys
// and key prefixes, the refresh status's stored reason codes, the scheduler's job names and a refresh job's data, and
// the backup page. A rename orphans that data on the next upgrade, in every subreddit, unless a migration moves it
// (INVARIANTS.md, "Live state keeps its names"). Each adapter's own tests use its names too, but a rename made in both
// would pass them; this list changes only with the migration that moves the data, so a failure here is a rename to
// undo, or to ship with its migration.

// Each case reads one source file; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ROOT = new URL("../", import.meta.url);

/** A source file, and a name it holds exactly as written there. */
type LiveName = readonly [file: string, name: string];

const CONFIG_STORE = "src/configuration/adapters/redisConfigStore.ts";
const LIVE_POSTS = "src/rotation/adapters/redisLivePosts.ts";
const REFRESH_STATUS = "src/rotation/adapters/redisRefreshStatus.ts";
const RETIRED_RECORDS = "src/rotation/adapters/redisRetiredRefreshRecords.ts";
const REFRESH_JOBS = "src/rotation/adapters/schedulerRefreshJobs.ts";
const COMPOSITION = "src/composition/ports.ts";

/** The refresh status's reason codes, as its reader reads them back from Redis. */
const REASON_CODES = ["apply", "hold", "retry", "publish", "handover", "rotate", "end", "ending", "requested"];

const LIVE_NAMES: readonly LiveName[] = [
    [CONFIG_STORE, '"Configuration"'],
    [CONFIG_STORE, '"WebConfigSaved"'],
    [CONFIG_STORE, '"LastRevision"'],
    [CONFIG_STORE, '"LastRejectedRevision"'],
    [CONFIG_STORE, '"ConfigPageRetired"'],
    ["src/configuration/adapters/redisBackupState.ts", '"BackupState"'],
    ["src/configuration/adapters/redisBackupState.ts", '"BackupLock"'],
    ["src/configuration/adapters/redisMigrationLog.ts", '"AppliedMigrations"'],
    ["src/rotation/adapters/redisAppliedThreadConfigs.ts", '"AppliedThreadConfigsByName"'],
    ["src/rotation/adapters/redisAppliedThreadConfigs.ts", '"PinsPlacedByName"'],
    ["src/rotation/adapters/redisWriteJournal.ts", '"PendingRedditWrites"'],
    ["src/rotation/adapters/redisWriteJournal.ts", "`PublicationWindow:"],
    ["src/changes/adapters/redisChangeHistory.ts", "`DeletedPost:"],
    ["src/changes/adapters/redisChangeHistory.ts", '"PendingDeletionIds"'],
    [LIVE_POSTS, '"StickyPostStore"'],
    [LIVE_POSTS, '"PendingHandovers"'],
    [LIVE_POSTS, '"PendingEndings"'],
    [LIVE_POSTS, '"OwnText"'],
    // A key made per post or per thread config: its prefix, as its template literal opens.
    [LIVE_POSTS, "`CommentCap:"],
    ["src/rotation/adapters/redisRefreshCheckRuns.ts", '"RefreshCheckRuns"'],
    ["src/rotation/adapters/redisRefreshCheckRuns.ts", '"RefreshCheckLastCompleted"'],
    [REFRESH_STATUS, '"RefreshStatus:"'],
    ...REASON_CODES.map((code: string): LiveName => [REFRESH_STATUS, `case "${code}":`]),
    [RETIRED_RECORDS, '"AppliedThreadConfigs"'],
    [RETIRED_RECORDS, '"RefreshStatus"'],
    ["src/maintenance/adapters/redisUpgradeLock.ts", '"AppUpgradeLock"'],
    ["src/highlights/adapters/redisHighlightLock.ts", '"HighlightLock"'],
    ["src/rotation/adapters/redisThreadLocks.ts", "`ThreadLock:"],
    ["src/changes/adapters/redisChangeHistory.ts", '"ChangeHistory"'],
    [COMPOSITION, '"UnreadableConfigAlertSent"'],
    [COMPOSITION, '"RefreshFailureAlertSent"'],
    [COMPOSITION, '"BackupFailureAlertSent"'],
    [COMPOSITION, '"TooManyRunningAlertSent"'],
    [COMPOSITION, '"RestoreFailureAlertSent"'],
    [COMPOSITION, '"MigrationFailureAlertSent"'],
    [COMPOSITION, '"RefreshFailureAlertSent:"'],
    [REFRESH_JOBS, '"RefreshStickyPosts"'],
    [REFRESH_JOBS, '"RefreshCheck"'],
    [REFRESH_JOBS, "data: { configName, deliveryId:"],
    [REFRESH_JOBS, '["deliveryId"]'],
    [REFRESH_JOBS, '["configName"]'],
    ["src/configuration/adapters/schedulerBackupJobs.ts", '"WriteBackupPage"'],
    ["src/configuration/codecs/backupFormat.ts", '"stickymgr/backup"'],
];

describe("the live state's names", (): void => {
    it.for(LIVE_NAMES)("are kept: %s names %s", TEST_OPTIONS, ([file, name]): void => {
        expect.assertions(1);

        expect(readFileSync(new URL(file, ROOT), "utf8")).toContain(name);
    });
});
