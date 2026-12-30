import type { UiResponse } from "@devvit/web/shared";
import { describeListProblem } from "../../../configuration/views.js";
import type { RecoveryState, RecoveryReview } from "../../../configuration/views.js";
import { REVISION_PREFIX, THREAD_FORM_NAMES } from "../fields/threadFields.js";
import { summaryToken } from "../fields/threadTokens.js";
import type { RecoveryReads } from "../forms/threadAccess.js";
import { layOutImport } from "./importForms.js";
import { layOutRecovery } from "./recoveryForms.js";

type Review = Extract<RecoveryState, Readonly<{ kind: "review" }>>;

const REVIEW = "review/";
const RESTART = "restart/";
export const STALE = "The backup or thread settings changed. Reopen Sticky Manager threads for a fresh review.";

export function blocked(state: RecoveryState): UiResponse | undefined {
    switch (state.kind) {
        case "unavailable":
            return { showToast: "Could not check stickymgr/backup. Nothing changed. Reopen Threads to retry." };
        case "unrecognised":
            return {
                showToast:
                    "An unfamiliar page occupies stickymgr/backup. Move it or restore a Sticky Manager revision on the wiki before retrying.",
            };
        case "new":
        case "stored":
        case "review":
            return undefined;
    }
}

export async function chooseSource(
    state: Review,
    context: Pick<RecoveryReads, "listBackupRevisions">,
    notice?: string,
): Promise<UiResponse> {
    const revisions = await context.listBackupRevisions();
    const form = layOutImport({
        revisions,
        source: REVISION_PREFIX + state.revisionId,
        text: "",
        help: {},
        notice,
        recovery: true,
    });
    return { showForm: { name: THREAD_FORM_NAMES.import, form } };
}

/** The menu and a stale Add submission must both respect a surviving backup. */
export async function offerRecovery(context: RecoveryReads): Promise<UiResponse | undefined> {
    const state = await context.inspectRecovery();
    return state.kind === "review" ? await chooseSource(state, context) : blocked(state);
}

export function reviewStep(source: string): Readonly<{ step: "review" | "restart" | "ordinary"; source: string }> {
    if (source.startsWith(REVIEW)) {
        return { step: "review", source: source.slice(REVIEW.length) };
    }
    if (source.startsWith(RESTART)) {
        return { step: "restart", source: source.slice(RESTART.length) };
    }
    return { step: "ordinary", source };
}

export function presentRecovery(review: RecoveryReview, source: string, yaml: string | undefined): UiResponse {
    const { token, problems, restartProblems } = review;
    const confirming = token.step === "restart";
    const form = layOutRecovery({
        ...review,
        confirming,
        source,
        yaml,
        token: summaryToken(token.listFingerprint, token.textFingerprint, (confirming ? RESTART : REVIEW) + source),
        problems: problems.map(describeListProblem),
        restartProblems: restartProblems.map(describeListProblem),
    });
    return { showForm: { name: THREAD_FORM_NAMES.importSummary, form } };
}
