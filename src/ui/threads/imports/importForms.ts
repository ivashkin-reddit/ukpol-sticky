import type { Form, FormField } from "@devvit/web/shared";
import type { BackupRevision } from "../../../configuration/index.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, describe, identityField } from "../../shared/selectFields.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { shownText } from "../../shared/shownText.js";
import { yamlField } from "../fields/threadFieldLayouts.js";
import { NEXT, REVISION_PREFIX, SOURCE_PASTE, START_FRESH, THREAD_FIELDS } from "../fields/threadFields.js";
import { summaryToken } from "../fields/threadTokens.js";
import type { SummarisedImport } from "./importText.js";
import { describeImportSummary } from "./importText.js";

// The import forms: a source, pasted or one of the backup page's revisions, then a summary of what replacing every
// thread config with it would do, before anything does.

type Option = Readonly<{ label: string; value: string }>;

/** How the import form's Source names the pasted text. */
export const PASTE_LABEL = "The text pasted below";

/** What each import form is for: its description's first sentences. */
const IMPORT_PURPOSE =
    "Replace every thread config with the text pasted below, or with an earlier backup. The next form shows what would change before anything does.";
const SUMMARY_PURPOSE = "What importing this source would change.";

/** What the import form shows. */
export interface ImportView {
    readonly recovery?: boolean;
    /** The backup page's latest revisions, newest first. */
    readonly revisions: readonly BackupRevision[];
    /** The source chosen, when the form is shown again: SOURCE_PASTE, or REVISION_PREFIX and a revision's ID. */
    readonly source: string;
    /** The pasted text, when the form is shown again. */
    readonly text: string;
    readonly help: FieldHelp;
    readonly notice: string | undefined;
}

/** The import form: where the thread configs come from. */
export function layOutImport(view: ImportView): Form {
    const options: Option[] = [
        { label: PASTE_LABEL, value: SOURCE_PASTE },
        ...(view.recovery === true ? [{ label: "Start fresh", value: START_FRESH }] : []),
        ...view.revisions.map((revision: BackupRevision): Option => ({
            label: revision.reason,
            value: `${REVISION_PREFIX}${revision.revisionId}`,
        })),
    ];
    return {
        title: view.recovery === true ? "Review backup" : "Import thread configs",
        description: describe([
            view.recovery === true
                ? "Settings were found on the backup page. Review a revision, paste corrected YAML or start fresh. Nothing has been restored."
                : IMPORT_PURPOSE,
            view.notice,
        ]),
        fields: [
            choiceField(
                {
                    name: THREAD_FIELDS.source,
                    label: "Source",
                    options,
                    chosen: view.source,
                    standing: THREAD_PROMPTS.source,
                },
                view.help,
            ),
            yamlField(view.text, THREAD_PROMPTS.importYaml, view.help),
        ],
        acceptLabel: "Show what would change",
        cancelLabel: "Cancel",
    };
}

/** What the import summary form shows. */
export interface ImportSummaryView {
    readonly summary: SummarisedImport;
    /** The source as the import form submitted it: SOURCE_PASTE, or REVISION_PREFIX and a revision's ID. */
    readonly source: string;
    /** How the source reads: PASTE_LABEL, or the revision's reason. */
    readonly sourceLabel: string;
    /** The pasted text, shown again to edit; undefined for a revision. */
    readonly text: string | undefined;
    readonly notice: string | undefined;
}

/** "Replace all thread configs", offered only when nothing would refuse the import, or "Show what would change again". */
function nextField(summary: SummarisedImport): FormField {
    const again: Option = { label: "Show what would change again", value: NEXT.again };
    const refused = summary.problems.length > 0;
    const options = refused ? [again] : [{ label: "Replace all thread configs", value: NEXT.replace }, again];
    return choiceField(
        {
            name: THREAD_FIELDS.next,
            label: "Next",
            options,
            chosen: refused ? NEXT.again : undefined,
            standing: THREAD_PROMPTS.next,
        },
        {},
    );
}

/** The import summary form: the source as summarised, what would change, and a choice to replace or look again. */
export function layOutImportSummary(view: ImportSummaryView): Form {
    const { summary } = view;
    const token = summaryToken(summary.listFingerprint, summary.textFingerprint, view.source);
    return {
        title: "Import thread configs: what would change",
        description: describe([
            SUMMARY_PURPOSE,
            view.notice,
            summary.problems.length === 0
                ? "Nothing changes until you choose Replace all thread configs."
                : "It cannot be imported until the problems listed are fixed.",
        ]),
        fields: [
            identityField(THREAD_FIELDS.summaryOf, "Source", { label: view.sourceLabel, value: token }),
            shownText(THREAD_FIELDS.changes, "What would change", describeImportSummary(summary)),
            ...(view.text === undefined ? [] : [yamlField(view.text, THREAD_PROMPTS.summaryYaml, {})]),
            nextField(summary),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}
