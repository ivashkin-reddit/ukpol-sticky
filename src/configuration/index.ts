// Thread configuration: the managed threads moderators define, each change to them made through one checked
// transaction, backed up to a mod-only wiki page, restored from it after a reinstall, and imported from it or a paste;
// and the 2.0.0 upgrade that retired the config page. Its use cases take the ports in ports.ts; src/composition/index.ts
// wires the adapters.

export { catchUpBackup, LISTED_REVISIONS, listBackupRevisions, writeBackup } from "./backups/backup.js";
export type { BackupOutcome } from "./backups/backup.js";
export { changeThreadConfigs } from "./changePath.js";
export type { ChangeOutcome, ChangeRequest, Expectation } from "./changePath.js";
export { describeListProblem, describeTextProblem, problemField } from "./configProblemWording.js";
export { BACKUP_PAGE, MAX_PASTE_LENGTH } from "./domain/backupFormat.js";
export type { BackupHeader } from "./domain/backupFormat.js";
export { diffLists } from "./domain/changeEntry.js";
export type { ChangedThread, ChangeEffects, ListDiff, PlanContext } from "./domain/changeEntry.js";
export { markdownLink, renderEndNote } from "./domain/endNoteTemplate.js";
export { canonicalJson, fingerprint } from "./domain/fingerprint.js";
export { listProblems, MAX_RUNNING } from "./domain/listProblems.js";
export type { ListProblem } from "./domain/listProblems.js";
export { planChange, versionAfterEnd } from "./domain/threadChange.js";
export type { ChangePlan, ThreadChange, ThreadSettings, ThreadTexts } from "./domain/threadChange.js";
export {
    AGE_LIMIT_HOURS,
    checkThreadConfigSchema,
    getPin,
    getSchedule,
    isOneOff,
    lifecycleOf,
    MAX_SLOT,
    ONE_OFF,
    SCHEDULE_FREQUENCIES,
} from "./domain/threadConfig.js";
export type { Pin, Schedule, ThreadConfig, ThreadLifecycle } from "./domain/threadConfig.js";
export { THREAD_LIMITS } from "./domain/threadConfigChecks.js";
export type { ThreadField } from "./domain/threadConfigChecks.js";
export { readThreadConfigsText } from "./domain/threadConfigsText.js";
export type { ConfigPageProblem, ThreadConfigsRead } from "./domain/threadConfigsText.js";
export { publicationTitle, renderTitle } from "./domain/titleTemplate.js";
export { describeFields } from "./fieldNames.js";
export { describeImport } from "./backups/importing.js";
export type { ImportSource, ImportSummary } from "./backups/importing.js";
export { alertListProblems } from "./listProblemsAlert.js";
export { recordEveryMigration, runMigrations } from "./migration/migrations.js";
export type { Migration } from "./migration/migrations.js";
export { UnreadableConfigError } from "./ports.js";
export type {
    BackupPage,
    BackupRevision,
    BackupState,
    BackupStateView,
    BackupWrites,
    ConfigPage,
    ConfigPageRevision,
    ConfigReadPorts,
    ConfigStore,
    ConfigurationPorts,
    ListRead,
    ListTransaction,
    MigrationLog,
    PageRevision,
    RetiredMarker,
    RetirementRecord,
    StoredList,
    ThreadConfigStore,
    ThreadRefreshes,
} from "./ports.js";
export { inspectRecovery } from "./backups/restore.js";
export type { RecoveryState } from "./backups/restore.js";
export { CONFIG_PAGE_NOTICE_START, configPageNotice, retireConfigPage } from "./migration/retirement.js";
export { checkRunningCount } from "./runningCount.js";
export { getThreadConfigs, readForManagement } from "./storedConfigs.js";
export { getThreadConfigsStatus } from "./threadConfigsStatus.js";
export type { BackupStatus, ThreadConfigsStatus } from "./threadConfigsStatus.js";

export {
    lifecycleAfter,
    offersPlainDelete,
    reviewMode,
    THREAD_INTENTS,
    offeredIntents,
    chosenIntent,
} from "./domain/lifecycle.js";
export type { ThreadIntent } from "./domain/lifecycle.js";
