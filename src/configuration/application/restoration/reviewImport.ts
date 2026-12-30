import { fingerprint } from "../../domain/fingerprint.js";
import type { ListProblem } from "../../domain/listProblems.js";
import { offeredActions, restoreCandidates } from "../../domain/restoreReview.js";
import type { RestoreAction } from "../../domain/restoreReview.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { describeImport } from "../backups/importing.js";
import type { ImportSummary, ImportSource, ImportPorts } from "../backups/importing.js";
import { inspectRecovery } from "../backups/restore.js";
import type { RecoveryState } from "../backups/restore.js";
import { planChange } from "../evaluate.js";

export type Source = ImportSource | Readonly<{ kind: "fresh" }>;
type Head = Extract<RecoveryState, { kind: "review" }>;
type Summary = Extract<ImportSummary, { kind: "summary" }>;
export interface ReviewToken {
    readonly step: "ordinary" | "review" | "restart";
    readonly listFingerprint: string;
    readonly textFingerprint: string;
}
export interface RecoveryReview {
    readonly kind: "recovery";
    readonly revision: string;
    readonly configs: readonly ThreadConfig[];
    readonly paused: readonly ThreadConfig[];
    readonly names: readonly string[];
    readonly problems: readonly ListProblem[];
    readonly restartProblems: readonly ListProblem[];
    readonly actions: readonly RestoreAction[];
    readonly token: ReviewToken;
}
export type ImportReview =
    | RecoveryReview
    | Readonly<{ kind: "stale" }>
    | Readonly<{ kind: "blocked"; state: RecoveryState }>
    | Readonly<{ kind: "invalid"; summary: Exclude<ImportSummary, { kind: "summary" }>; head: Head | undefined }>
    | Readonly<{ kind: "ordinary"; summary: Summary; changed?: "list" | "text" }>;

function pausedProblems(configs: readonly ThreadConfig[], at: Date): readonly ListProblem[] {
    const plan = planChange(
        [],
        { kind: "replace", source: "import", revisionId: undefined, configs },
        { at, moderator: undefined },
    );
    return plan.kind === "refused" ? plan.problems : [];
}
function recovery(
    summary: Summary,
    head: Head,
    options: Readonly<{ source: Source; at: Date; restart: boolean }>,
): RecoveryReview {
    const { configs, problems: restartProblems, listFingerprint } = summary;
    const { names, paused } = restoreCandidates(configs);
    const problems = pausedProblems(paused, options.at);
    const actions = offeredActions({
        fresh: options.source.kind === "fresh",
        restart: options.restart,
        canPause: paused.length > 0 && problems.length === 0,
        canRestart: names.length > 0 && restartProblems.length === 0,
    });
    const step = actions.includes("confirmRestart") ? "restart" : "review";
    const identity = options.source.kind === "revision" ? options.source.revisionId : options.source.kind;
    const textFingerprint = fingerprint([
        step,
        options.source.kind,
        identity,
        head.revisionId,
        summary.textFingerprint,
    ]);
    return {
        kind: "recovery",
        revision: head.revisionId,
        configs,
        paused,
        names,
        problems,
        restartProblems,
        actions,
        token: { step, listFingerprint, textFingerprint },
    };
}

async function describeSource(
    { source, restart, head }: Readonly<{ source: Source; restart: boolean; head: Head | undefined }>,
    ports: ImportPorts,
): Promise<ImportReview> {
    const summary = await describeImport(
        source.kind === "fresh" ? { kind: "paste", text: "# Start fresh" } : source,
        ports,
    );
    if (summary.kind !== "summary") {
        return { kind: "invalid", summary, head };
    }
    if (head === undefined) {
        return {
            kind: "ordinary",
            summary:
                source.kind === "revision"
                    ? { ...summary, textFingerprint: fingerprint([source.revisionId, summary.textFingerprint]) }
                    : summary,
        };
    }
    if (summary.listFingerprint !== head.listFingerprint) {
        return { kind: "stale" };
    }
    return recovery(summary, head, { source, at: ports.now(), restart });
}

export async function readReview(source: Source, restart: boolean, ports: ImportPorts): Promise<ImportReview> {
    const state = await inspectRecovery(ports);
    if (state.kind === "unavailable" || state.kind === "unrecognised") {
        return { kind: "blocked", state };
    }
    const head = state.kind === "review" ? state : undefined;
    if (source.kind === "fresh" && head === undefined) {
        return { kind: "stale" };
    }
    return await describeSource({ source, restart, head }, ports);
}
export async function reviewImport(source: Source, ports: ImportPorts): Promise<ImportReview> {
    return await readReview(source, false, ports);
}
