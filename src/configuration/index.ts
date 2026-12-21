// Thread configuration: the managed threads moderators define, each change to them made through one checked
// transaction, backed up to a mod-only wiki page, restored from it after a reinstall, and imported from it or a paste;
// and the 2.0.0 upgrade that retired the config page. Its use cases take the ports in ports.ts; src/composition/index.ts
// wires the adapters.

export { catchUpBackup, listBackupRevisions, writeBackup } from "./application/backups/backup.js";
export type { BackupOutcome } from "./application/backups/backup.js";
export { changeThreadConfigs } from "./application/changePath.js";
export type { ChangeOutcome, ChangeRequest } from "./application/changePath.js";
export { markdownLink, renderEndNote } from "./domain/endNoteTemplate.js";
export { fingerprint } from "./domain/fingerprint.js";
export { planChange } from "./application/evaluate.js";
export { versionAfterEnd } from "./domain/threadChange.js";
export { getPin, getSchedule, isOneOff, lifecycleOf } from "./domain/threadConfig.js";
export type { Pin, Schedule, ThreadConfig, ThreadLifecycle } from "./domain/threadConfig.js";
export { THREAD_LIMITS } from "./domain/threadConfigChecks.js";
export { readThreadConfigsText } from "./codecs/threadConfigsText.js";
export { publicationTitle, renderTitle } from "./domain/titleTemplate.js";
export { describeImport } from "./application/backups/importing.js";
export { recordEveryMigration, runMigrations } from "./application/migration/migrations.js";
export type { Migration } from "./application/migration/migrations.js";
export { UnreadableConfigError } from "./ports.js";
export type { ConfigReadPorts, ConfigurationPorts, ThreadRefreshes } from "./ports.js";
export { inspectRecovery } from "./application/backups/restore.js";
export { retireConfigPage } from "./application/migration/retirement.js";
export { checkRunningCount } from "./application/runningCount.js";
export { getThreadConfigs, readForManagement } from "./application/storedConfigs.js";
export { getThreadConfigsStatus } from "./application/threadConfigsStatus.js";
export { offersPlainDelete } from "./domain/lifecycle.js";
