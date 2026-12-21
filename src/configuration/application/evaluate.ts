import { backupDocumentsLength, HEADER_ALLOWANCE, MAX_BACKUP_LENGTH } from "../codecs/backupFormat.js";
import { checkThreadConfigSchema } from "../codecs/schema.js";
import type { PlanContext } from "../domain/changeEntry.js";
import { assessList } from "../domain/listProblems.js";
import type { ListProblem } from "../domain/listProblems.js";
import { evaluateChange } from "../domain/threadChange.js";
import type { ChangePlan, ThreadChange } from "../domain/threadChange.js";
import type { ThreadConfig } from "../domain/threadConfig.js";

// Use the same shape and size checks for previews, transactions and status.
export function listProblems(configs: readonly ThreadConfig[]): readonly ListProblem[] {
    return assessList(configs, {
        length: backupDocumentsLength(configs) + HEADER_ALLOWANCE,
        maximum: MAX_BACKUP_LENGTH,
    });
}
export function planChange(stored: readonly ThreadConfig[], change: ThreadChange, context: PlanContext): ChangePlan {
    return evaluateChange(stored, change, { ...context, schema: checkThreadConfigSchema, problems: listProblems });
}
