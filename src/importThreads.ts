import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts } from "./composition.js";
import {
    changeThreadConfigs,
    describeImport,
    describeTextProblem,
    listBackupRevisions,
    MAX_PASTE_LENGTH,
} from "./configuration/index.js";
import type { BackupRevision, ChangeOutcome, ImportSource, ImportSummary } from "./configuration/index.js";
import { layOutImportSummary, PASTE_LABEL } from "./importForms.js";
import {
    EARLIER_BACKUP_LABEL,
    importedToast,
    LIST_CHANGED_NOTICE,
    NOTHING_IMPORTED,
    PASTE_REQUIRED_HELP,
    TEXT_CHANGED_NOTICE,
    UNKNOWN_REVISION_HELP,
} from "./importText.js";
import type { SummarisedImport } from "./importText.js";
import type { Moderator } from "./moderators.js";
import { authorise } from "./threadAccess.js";
import type { ThreadsContext } from "./threadAccess.js";
import { NEXT, REVISION_PREFIX, SOURCE_PASTE, THREAD_FIELDS, THREAD_FORM_NAMES } from "./threadFields.js";
import { BUSY_TOAST, FORM_UNREADABLE_NOTICE, NOT_OFFERED_NOTICE, tooLongHelp } from "./threadText.js";
import { readSummaryToken } from "./threadTokens.js";
import type { SummaryToken } from "./threadTokens.js";
import { noticed, showImport } from "./threadViews.js";
import type { ImportValues } from "./threadViews.js";

// The import forms' submissions: the import form answers with a summary of what replacing every thread config would
// do; the summary's "Replace all thread configs" replaces them through the change path, as one change, but only when
// the text and the stored list are still what it summarised, and nothing would refuse it.

/** An import form submission, each field as submitted, not yet checked. An empty paragraph arrives absent. */
export type ImportFormEvent = Readonly<{ source: string | undefined; yaml: string | undefined }>;

/** An import summary form submission, each field as submitted, not yet checked. */
export type ImportSummaryFormEvent = Readonly<{
    summaryOf: string | undefined;
    yaml: string | undefined;
    next: string | undefined;
}>;

/** An import as submitted: the form's values, the source they name, and a notice to show with its summary. */
interface ImportSubmission {
    readonly values: ImportValues;
    readonly source: ImportSource;
    readonly notice: string | undefined;
}

/** The source a form chose: the pasted text, or a backup revision by its ID; undefined for a choice no form offers. */
function readSource(values: ImportValues): ImportSource | undefined {
    if (values.source === SOURCE_PASTE) {
        return { kind: "paste", text: values.text };
    }

    const revisionId = values.source.startsWith(REVISION_PREFIX) ? values.source.slice(REVISION_PREFIX.length) : "";
    return revisionId === "" ? undefined : { kind: "revision", revisionId };
}

async function describeSource(source: ImportSource, context: ThreadsContext): Promise<string> {
    if (source.kind === "paste") {
        return PASTE_LABEL;
    }

    const revisions = await listBackupRevisions(configurationPorts(context));
    const revision = revisions.find((candidate: BackupRevision): boolean => candidate.revisionId === source.revisionId);
    return revision?.reason ?? EARLIER_BACKUP_LABEL;
}

async function showSummary(
    summary: SummarisedImport,
    submission: ImportSubmission,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { values, source } = submission;
    const form = layOutImportSummary({
        summary,
        source: values.source,
        sourceLabel: await describeSource(source, context),
        text: source.kind === "paste" ? values.text : undefined,
        notice: submission.notice,
    });
    return { showForm: { name: THREAD_FORM_NAMES.importSummary, form } };
}

/** The summary of what importing the source would do; otherwise the import form, saying beside its field why not. */
async function showDescribed(
    described: ImportSummary,
    submission: ImportSubmission,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { values } = submission;
    const field = submission.source.kind === "paste" ? THREAD_FIELDS.yaml : THREAD_FIELDS.source;
    switch (described.kind) {
        case "summary":
            return await showSummary(described, submission, context);
        case "tooLong":
            return await showImport(
                { values, help: { [field]: tooLongHelp(described.length, MAX_PASTE_LENGTH) }, notice: undefined },
                context,
            );
        case "unknownRevision":
            return await showImport({ values, help: { [field]: UNKNOWN_REVISION_HELP }, notice: undefined }, context);
        case "unreadableText":
            return await showImport(
                { values, help: { [field]: describeTextProblem(described.problem) }, notice: undefined },
                context,
            );
    }
}

/** Summarises the submitted source; a source no form offers, or no text pasted, shows the import form again. */
async function summariseSubmitted(values: ImportValues, context: ThreadsContext): Promise<UiResponse> {
    const source = readSource(values);
    if (source === undefined) {
        return await showImport({ values, help: {}, notice: NOT_OFFERED_NOTICE }, context);
    }

    if (source.kind === "paste" && values.text === "") {
        return await showImport(
            { values, help: { [THREAD_FIELDS.yaml]: PASTE_REQUIRED_HELP }, notice: undefined },
            context,
        );
    }

    const described = await describeImport(source, configurationPorts(context));
    return await showDescribed(described, { values, source, notice: undefined }, context);
}

/** The import form's submission: a summary of what importing would do, before anything does. */
export async function onImportForm(event: ImportFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "an import summary");
    return access.kind === "refused"
        ? access.response
        : await summariseSubmitted({ source: event.source ?? SOURCE_PASTE, text: event.yaml ?? "" }, context);
}

/** An import confirmed: the summary as the form carried it, and the summary of the same source now. */
interface Confirmed {
    readonly moderator: Moderator;
    readonly token: SummaryToken;
    readonly submission: ImportSubmission;
    readonly summary: SummarisedImport;
}

/** The summary again, after a replacement that was not made; the change path logged why. */
async function describeAgain(
    confirmed: Confirmed,
    notice: string | undefined,
    context: ThreadsContext,
): Promise<UiResponse> {
    const submission = { ...confirmed.submission, notice };
    const described = await describeImport(submission.source, configurationPorts(context));
    return await showDescribed(described, submission, context);
}

async function answer(outcome: ChangeOutcome, confirmed: Confirmed, context: ThreadsContext): Promise<UiResponse> {
    switch (outcome.kind) {
        case "saved":
            return { showToast: outcome.entry.kind === "replace" ? importedToast(outcome.entry) : NOTHING_IMPORTED };
        case "repeated":
        case "unchanged":
            return { showToast: NOTHING_IMPORTED };
        case "busy":
            return { showToast: BUSY_TOAST };
        case "stale":
            console.warn(
                `u/${confirmed.moderator.username}'s import met a change to the thread configs since its summary; showed a fresh one.`,
            );
            return await describeAgain(confirmed, LIST_CHANGED_NOTICE, context);
        case "conflict":
        case "refused":
        case "unreadable":
            console.warn(
                `u/${confirmed.moderator.username}'s import was not made (${outcome.kind}); showed the summary again.`,
            );
            return await describeAgain(confirmed, undefined, context);
    }
}

async function replaceAll(confirmed: Confirmed, context: ThreadsContext): Promise<UiResponse> {
    const { source } = confirmed.submission;
    const outcome = await changeThreadConfigs(
        {
            change: {
                kind: "replace",
                configs: confirmed.summary.configs,
                source: "import",
                revisionId: source.kind === "revision" ? source.revisionId : undefined,
            },
            expected: { kind: "list", fingerprint: confirmed.token.listFingerprint },
            moderator: confirmed.moderator.username,
            dropOwnText: false,
        },
        configurationPorts(context),
    );
    return await answer(outcome, confirmed, context);
}

/** What stopped a summary holding: the notice the fresh summary shows, and the warning a refused Replace all logs. */
interface SummaryChanged {
    readonly next: string | undefined;
    readonly notice: string;
    readonly warning: string;
}

/** The summary as it stands now, after the one the moderator saw stopped holding; a refused Replace all is warned. */
async function showChanged(
    confirmed: Confirmed,
    changed: SummaryChanged,
    context: ThreadsContext,
): Promise<UiResponse> {
    if (changed.next === NEXT.replace) {
        console.warn(`u/${confirmed.moderator.username}'s ${changed.warning}; showed a fresh one.`);
    }

    return await showSummary(confirmed.summary, { ...confirmed.submission, notice: changed.notice }, context);
}

/**
 * Replaces every thread config when the moderator chose to and the summary still holds: the text and the stored list
 * as summarised, and nothing that would refuse it. Otherwise the summary as it stands now.
 */
async function confirm(confirmed: Confirmed, next: string | undefined, context: ThreadsContext): Promise<UiResponse> {
    const { token, summary, submission } = confirmed;
    if (submission.source.kind === "paste" && summary.textFingerprint !== token.textFingerprint) {
        const warning = "import summary no longer matches its pasted text";
        return await showChanged(confirmed, { next, notice: TEXT_CHANGED_NOTICE, warning }, context);
    }

    if (summary.listFingerprint !== token.listFingerprint) {
        const warning = "import met a change to the thread configs since its summary";
        return await showChanged(confirmed, { next, notice: LIST_CHANGED_NOTICE, warning }, context);
    }

    return next === NEXT.replace && summary.problems.length === 0
        ? await replaceAll(confirmed, context)
        : await showSummary(summary, submission, context);
}

async function confirmSubmitted(
    request: Readonly<{ moderator: Moderator; token: SummaryToken; event: ImportSummaryFormEvent }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const values = { source: request.token.source, text: request.event.yaml ?? "" };
    const source = readSource(values);
    if (source === undefined) {
        return await showImport(noticed(NOT_OFFERED_NOTICE), context);
    }

    const submission = { values, source, notice: undefined };
    const summary = await describeImport(source, configurationPorts(context));
    return summary.kind === "summary"
        ? await confirm({ ...request, submission, summary }, request.event.next, context)
        : await showDescribed(summary, submission, context);
}

/** The import summary form's submission. The summary it carries is read from the form as untrusted and checked again. */
export async function onImportSummaryForm(event: ImportSummaryFormEvent, context: ThreadsContext): Promise<UiResponse> {
    const access = await authorise(context, "an import");
    if (access.kind === "refused") {
        return access.response;
    }

    const token = readSummaryToken(event.summaryOf);
    if (token === undefined) {
        console.warn(`u/${access.moderator.username} submitted an import summary that names no summary.`);
        return await showImport(noticed(FORM_UNREADABLE_NOTICE), context);
    }

    return await confirmSubmitted({ moderator: access.moderator, token, event }, context);
}
