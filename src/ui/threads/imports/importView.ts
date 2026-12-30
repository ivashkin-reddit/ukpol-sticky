import type { UiResponse } from "@devvit/web/shared";
import { THREAD_FORM_NAMES, SOURCE_PASTE } from "../fields/threadFields.js";
import type { RecoveryReads } from "../forms/threadAccess.js";
import type { Again } from "../forms/threadViews.js";
import { layOutImport } from "./importForms.js";
/** The import form's values: the source chosen and the text pasted. */
export type ImportValues = Readonly<{ source: string; text: string }>;

/** The import form, offering the backup page's latest revisions. */
export async function showImport(
    again: Again<ImportValues>,
    context: Pick<RecoveryReads, "listBackupRevisions">,
): Promise<UiResponse> {
    const revisions = await context.listBackupRevisions();
    const values = again.values ?? { source: SOURCE_PASTE, text: "" };
    const form = layOutImport({ revisions, ...values, help: again.help, notice: again.notice });
    return { showForm: { name: THREAD_FORM_NAMES.import, form } };
}
