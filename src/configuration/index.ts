// Thread configuration: moderators define their managed threads on the config page; this module checks, stores and
// serves those thread configs. Its use cases take the ports in ports.ts; src/composition.ts wires the adapters.

export { installConfigPage } from "./configPageInstall.js";
export { applyConfigPageRevision } from "./configPageRevision.js";
export type { ConfigPageOutcome } from "./configPageRevision.js";
export { getConfigPageStatus } from "./configPageStatus.js";
export type { ConfigPageState, ConfigPageStatus, ConfigStatusPorts, StoredThreadConfigs } from "./configPageStatus.js";
export { describeListProblem, describeProblemForStatus, problemField } from "./configProblemWording.js";
export { catchUpBackup, listBackupRevisions, writeBackup } from "./backup.js";
export { changeThreadConfigs } from "./changePath.js";
export type { ChangeOutcome, ChangeRequest, Expectation } from "./changePath.js";
export type { BackupOutcome } from "./backup.js";
export { BACKUP_PAGE, MAX_PASTE_LENGTH } from "./domain/backupFormat.js";
export type { BackupHeader } from "./domain/backupFormat.js";
export { diffLists } from "./domain/changeEntry.js";
export type { ChangeEffects, ListDiff, PlanContext } from "./domain/changeEntry.js";
export { fingerprint } from "./domain/fingerprint.js";
export { listProblems, MAX_RUNNING } from "./domain/listProblems.js";
export type { ListProblem } from "./domain/listProblems.js";
export { planChange } from "./domain/threadChange.js";
export type { ChangePlan, ThreadChange, ThreadSettings, ThreadTexts } from "./domain/threadChange.js";
export { checkThreadConfigSchema, getPin, getSchedule, MAX_SLOT } from "./domain/threadConfig.js";
export type { Pin, Schedule, ThreadConfig } from "./domain/threadConfig.js";
export type { ThreadField } from "./domain/threadConfigChecks.js";
export { markdownLink, renderEndNote } from "./domain/endNoteTemplate.js";
export { readThreadConfigsText } from "./domain/threadConfigsText.js";
export type { ConfigPageProblem, ThreadConfigsRead } from "./domain/threadConfigsText.js";
export { renderTitle } from "./domain/titleTemplate.js";
export { describeFields } from "./fieldNames.js";
export { describeImport } from "./importing.js";
export { alertListProblems } from "./listProblemsAlert.js";
export { restoreFromBackup } from "./restore.js";
export type { RestoreOutcome } from "./restore.js";
export type { ImportSource, ImportSummary } from "./importing.js";
export { checkRunningCount } from "./runningCount.js";
export { UnreadableConfigError } from "./ports.js";
export type {
    BackupPage,
    BackupRevision,
    BackupState,
    BackupStateView,
    ConfigPage,
    ConfigPageRevision,
    ConfigReadPorts,
    ConfigStore,
    ConfigurationPorts,
    ListRead,
    ListTransaction,
    PageRevision,
    StoredList,
    ThreadConfigStore,
    ThreadRefreshes,
} from "./ports.js";
export { getThreadConfigs, storeThreadConfigs } from "./storedConfigs.js";
