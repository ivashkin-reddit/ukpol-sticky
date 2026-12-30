import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { ConfigurationPorts } from "../../ports.js";
import { inspectRecovery } from "../backups/restore.js";
import { changeThreadConfigs } from "../editing/changeThreadConfigs.js";
import type { ChangeOutcome } from "../editing/changeThreadConfigs.js";
import { readReview } from "./reviewImport.js";
import type { ImportReview, RecoveryReview, ReviewToken, Source } from "./reviewImport.js";

interface Confirmation {
    readonly source: Source;
    readonly moderator: string;
    readonly token: ReviewToken;
    readonly next: string | undefined;
}
export type ImportResult = ImportReview | Readonly<{ kind: "applied"; outcome: ChangeOutcome; recovery: boolean }>;

async function replace(
    request: Confirmation,
    { configs, revision }: Readonly<{ configs: readonly ThreadConfig[]; revision?: string }>,
    ports: ConfigurationPorts,
): Promise<ImportResult> {
    const { source, token, moderator } = request;
    const current = await inspectRecovery(ports);
    const recovery = token.step !== "ordinary";
    if (
        recovery
            ? current.kind !== "review" ||
              current.revisionId !== revision ||
              current.listFingerprint !== token.listFingerprint
            : current.kind !== "stored" && current.kind !== "new"
    ) {
        return { kind: "stale" };
    }
    const outcome = await changeThreadConfigs(
        {
            change: {
                kind: "replace",
                source: "import",
                configs,
                revisionId: source.kind === "revision" ? source.revisionId : undefined,
            },
            expected: recovery ? { kind: "absent" } : { kind: "list", fingerprint: token.listFingerprint },
            moderator,
            dropOwnText: false,
        },
        ports,
    );
    return { kind: "applied", outcome, recovery };
}

async function restore(
    review: RecoveryReview,
    request: Confirmation,
    ports: ConfigurationPorts,
): Promise<ImportResult> {
    const { token, next, source } = request;
    if (
        token.step !== review.token.step ||
        token.textFingerprint !== review.token.textFingerprint ||
        token.listFingerprint !== review.token.listFingerprint
    ) {
        return { kind: "stale" };
    }
    const choice = review.actions.find((action): boolean => action === next);
    if (choice === undefined) {
        return next === "reviewRestart" ? review : { kind: "stale" };
    }
    if (choice === "again" || choice === "reviewRestart") {
        return await readReview(source, choice === "reviewRestart", ports);
    }
    return await replace(
        request,
        { configs: choice === "restorePaused" ? review.paused : review.configs, revision: review.revision },
        ports,
    );
}

async function ordinary(
    review: Extract<ImportReview, { kind: "ordinary" }>,
    request: Confirmation,
    ports: ConfigurationPorts,
): Promise<ImportResult> {
    const { summary } = review;
    if (summary.textFingerprint !== request.token.textFingerprint) {
        return { ...review, changed: "text" };
    }
    if (summary.listFingerprint !== request.token.listFingerprint) {
        if (request.next === "replace" && summary.matchesStored) {
            return { kind: "applied", outcome: { kind: "repeated" }, recovery: false };
        }
        return { ...review, changed: "list" };
    }
    if (request.next !== "replace" || summary.problems.length > 0) {
        return review;
    }
    return await replace(request, { configs: summary.configs }, ports);
}

/** Re-read the selected source. Never accept configs or an action list from a client. */
export async function confirmImport(request: Confirmation, ports: ConfigurationPorts): Promise<ImportResult> {
    const { token, source } = request;
    const review = await readReview(source, token.step === "restart", ports);
    if (review.kind === "recovery") {
        return await restore(review, request, ports);
    }
    if (review.kind !== "ordinary") {
        return review;
    }
    return token.step === "ordinary" ? await ordinary(review, request, ports) : { kind: "stale" };
}
