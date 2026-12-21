import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts } from "../../../composition/index.js";
import { listBackupRevisions } from "../../../configuration/index.js";
import { THREAD_FORM_NAMES, SOURCE_PASTE } from "../fields/threadFields.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import type { Again } from "../forms/threadViews.js";
import { layOutImport } from "./importForms.js";
/** The import form's values: the source chosen and the text pasted. */
export type ImportValues = Readonly<{ source: string; text: string }>;

/** The import form, offering the backup page's latest revisions. */
export async function showImport(again: Again<ImportValues>, context: ThreadsContext): Promise<UiResponse> {
    const revisions = await listBackupRevisions(configurationPorts(context));
    const values = again.values ?? { source: SOURCE_PASTE, text: "" };
    const form = layOutImport({ revisions, ...values, help: again.help, notice: again.notice });
    return { showForm: { name: THREAD_FORM_NAMES.import, form } };
}
