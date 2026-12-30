import type { UiResponse } from "@devvit/web/shared";
import { describeTextProblem, MAX_PASTE_LENGTH } from "../../../configuration/views.js";
import type { ImportResult, ReviewSource, ImportSummary } from "../../../configuration/views.js";
import { FORM_UNREADABLE_NOTICE } from "../../shared/displayText.js";
import {
    NEXT,
    START_FRESH,
    REVISION_PREFIX,
    SOURCE_PASTE,
    THREAD_FIELDS,
    THREAD_FORM_NAMES,
} from "../fields/threadFields.js";
import { BUSY_TOAST, NOT_OFFERED_NOTICE, tooLongHelp } from "../fields/threadText.js";
import { readSummaryToken } from "../fields/threadTokens.js";
import type { SummaryToken } from "../fields/threadTokens.js";
import type { ThreadFormContext } from "../forms/threadAccess.js";
import { authorise } from "../forms/threadAccess.js";
import { noticed } from "../forms/threadViews.js";
import { layOutImportSummary, PASTE_LABEL } from "./importForms.js";
import type { SummarisedImport } from "./importText.js";
import {
    importedToast,
    LIST_CHANGED_NOTICE,
    NOTHING_IMPORTED,
    PASTE_REQUIRED_HELP,
    TEXT_CHANGED_NOTICE,
    UNKNOWN_REVISION_HELP,
} from "./importText.js";
import { showImport } from "./importView.js";
import type { ImportValues } from "./importView.js";
import { blocked, chooseSource, presentRecovery, reviewStep, STALE } from "./recovery.js";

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
    readonly source: ReviewSource;
    readonly notice: string | undefined;
}

/** The source a form chose: the pasted text, or a backup revision by its ID; undefined for a choice no form offers. */
function readSource(values: ImportValues): ReviewSource | undefined {
    if (values.source === START_FRESH) {
        return { kind: "fresh" };
    }
    if (values.source === SOURCE_PASTE) {
        return { kind: "paste", text: values.text };
    }

    const revisionId = values.source.startsWith(REVISION_PREFIX) ? values.source.slice(REVISION_PREFIX.length) : "";
    return revisionId === "" ? undefined : { kind: "revision", revisionId };
}

function showSummary(summary: SummarisedImport, submission: ImportSubmission): UiResponse {
    const { values, source } = submission;
    const form = layOutImportSummary({
        summary,
        source: values.source,
        sourceLabel: summary.revisionReason ?? PASTE_LABEL,
        text: source.kind === "paste" ? values.text : undefined,
        notice: submission.notice,
    });
    return { showForm: { name: THREAD_FORM_NAMES.importSummary, form } };
}

/** The summary of what importing the source would do; otherwise the import form, saying beside its field why not. */
async function showDescribed(
    described: ImportSummary,
    submission: ImportSubmission,
    context: ThreadFormContext<"imports">,
): Promise<UiResponse> {
    const { values } = submission;
    const field = submission.source.kind === "paste" ? THREAD_FIELDS.yaml : THREAD_FIELDS.source;
    switch (described.kind) {
        case "summary":
            return showSummary(described, submission);
        case "tooLong":
            return await showImport(
                { values, help: { [field]: tooLongHelp(described.length, MAX_PASTE_LENGTH) }, notice: undefined },
                context,
            );
        case "unknownRevision":
            return await showImport({ values, help: { [field]: UNKNOWN_REVISION_HELP }, notice: undefined }, context);
        case "emptyRecovery":
            return await showImport(
                {
                    values,
                    help: {
                        [field]:
                            "Stored settings are unreadable. Choose a backup or paste YAML with at least one thread.",
                    },
                    notice: undefined,
                },
                context,
            );
        case "unreadableText":
            return await showImport(
                { values, help: { [field]: describeTextProblem(described.problem) }, notice: undefined },
                context,
            );
    }
}

interface Submission {
    readonly moderator: string;
    readonly values: ImportValues;
    readonly next?: string | undefined;
    readonly token?: SummaryToken;
}

function changeNotice(review: Extract<ImportResult, { kind: "ordinary" }>, submission: Submission): string | undefined {
    if (review.changed === undefined) {
        return undefined;
    }
    const text = review.changed === "text";
    if (submission.next === NEXT.replace) {
        const warning = text
            ? "import summary no longer matches its pasted text"
            : "import met a change to the thread configs since its summary";
        console.warn(`u/${submission.moderator}'s ${warning}; showed a fresh one.`);
    }
    return text ? TEXT_CHANGED_NOTICE : LIST_CHANGED_NOTICE;
}

async function present(
    result: Exclude<ImportResult, { kind: "applied" }>,
    submission: ImportSubmission & Submission,
    context: ThreadFormContext<"imports">,
): Promise<UiResponse> {
    const { values } = submission;
    switch (result.kind) {
        case "blocked":
            return blocked(result.state) ?? { showToast: STALE };
        case "stale":
            return { showToast: STALE };
        case "invalid": {
            if (result.head === undefined) {
                return await showDescribed(result.summary, submission, context);
            }
            const notice =
                result.summary.kind === "unreadableText"
                    ? describeTextProblem(result.summary.problem)
                    : "Choose an available backup or paste valid YAML.";
            return await chooseSource(result.head, context, notice);
        }
        case "recovery":
            return presentRecovery(result, values.source, values.text);
        case "ordinary":
            return showSummary(result.summary, {
                ...submission,
                notice: changeNotice(result, submission) ?? submission.notice,
            });
    }
}

async function answer(
    result: Extract<ImportResult, { kind: "applied" }>,
    submission: ImportSubmission & Submission,
    context: ThreadFormContext<"imports">,
): Promise<UiResponse> {
    const { outcome } = result;
    if (result.recovery) {
        return {
            showToast: outcome.kind === "saved" ? "Saved the reviewed settings. Check Sticky Manager status." : STALE,
        };
    }
    switch (outcome.kind) {
        case "saved":
            return { showToast: outcome.entry.kind === "replace" ? importedToast(outcome.entry) : NOTHING_IMPORTED };
        case "repeated":
            return { showToast: "These settings are already saved. Nothing changed." };
        case "unchanged":
            return { showToast: NOTHING_IMPORTED };
        case "busy":
            return { showToast: BUSY_TOAST };
        case "stale":
        case "conflict":
        case "refused":
        case "unreadable": {
            console.warn(
                `u/${submission.moderator}'s import was not made (${outcome.kind}); showed the summary again.`,
            );
            const notice = outcome.kind === "stale" ? LIST_CHANGED_NOTICE : undefined;
            return await present(await context.reviewImport(submission.source), { ...submission, notice }, context);
        }
    }
}

async function submit(input: Submission, context: ThreadFormContext<"imports">): Promise<UiResponse> {
    const { values, token, moderator, next } = input;
    const source = readSource(values);
    if (source === undefined) {
        return await showImport({ values, help: {}, notice: NOT_OFFERED_NOTICE }, context);
    }
    if (source.kind === "paste" && values.text === "" && token === undefined) {
        return await showImport(
            { values, help: { [THREAD_FIELDS.yaml]: PASTE_REQUIRED_HELP }, notice: undefined },
            context,
        );
    }
    const result =
        token === undefined
            ? await context.reviewImport(source)
            : await context.confirmImport({
                  source,
                  moderator,
                  next,
                  token: { ...token, step: reviewStep(token.source).step },
              });
    const submission = { ...input, source, notice: undefined };
    return result.kind === "applied"
        ? await answer(result, submission, context)
        : await present(result, submission, context);
}

export async function onImportForm(event: ImportFormEvent, context: ThreadFormContext<"imports">): Promise<UiResponse> {
    const access = await authorise(context, "an import summary");
    if (access.kind === "refused") {
        return access.response;
    }
    return await submit(
        {
            moderator: access.moderator.username,
            values: { source: event.source ?? SOURCE_PASTE, text: event.yaml ?? "" },
        },
        context,
    );
}

export async function onImportSummaryForm(
    event: ImportSummaryFormEvent,
    context: ThreadFormContext<"imports">,
): Promise<UiResponse> {
    const access = await authorise(context, "an import");
    if (access.kind === "refused") {
        return access.response;
    }
    const token = readSummaryToken(event.summaryOf);
    if (token === undefined) {
        console.warn(`u/${access.moderator.username} submitted an import summary that names no summary.`);
        return await showImport(noticed(FORM_UNREADABLE_NOTICE), context);
    }
    return await submit(
        {
            moderator: access.moderator.username,
            values: { source: reviewStep(token.source).source, text: event.yaml ?? "" },
            token,
            next: event.next,
        },
        context,
    );
}
