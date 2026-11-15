// Thread configuration: moderators define their managed threads on the config page; this module checks, stores and
// serves those thread configs. Its use cases take the ports in ports.ts; src/composition.ts wires the adapters.

export { installConfigPage } from "./configPageInstall.js";
export { applyConfigPageRevision } from "./configPageRevision.js";
export type { ConfigPageOutcome } from "./configPageRevision.js";
export { getConfigPageStatus } from "./configPageStatus.js";
export type { ConfigPageState, ConfigPageStatus, ConfigStatusPorts, StoredThreadConfigs } from "./configPageStatus.js";
export { describeProblemForStatus } from "./configProblemWording.js";
export { BACKUP_PAGE, MAX_PASTE_LENGTH } from "./domain/backupFormat.js";
export type { BackupHeader } from "./domain/backupFormat.js";
export { fingerprint } from "./domain/fingerprint.js";
export { checkThreadConfigSchema, getPin, getSchedule, MAX_SLOT } from "./domain/threadConfig.js";
export type { Pin, Schedule, ThreadConfig } from "./domain/threadConfig.js";
export { markdownLink, renderEndNote } from "./domain/endNoteTemplate.js";
export { readThreadConfigsText } from "./domain/threadConfigsText.js";
export type { ConfigPageProblem, ThreadConfigsRead } from "./domain/threadConfigsText.js";
export { renderTitle } from "./domain/titleTemplate.js";
export { UnreadableConfigError } from "./ports.js";
export type { ConfigPage, ConfigPageRevision, ConfigReadPorts, ConfigStore, ConfigurationPorts } from "./ports.js";
export { getThreadConfigs, storeThreadConfigs } from "./storedConfigs.js";
