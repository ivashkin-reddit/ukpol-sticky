import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts } from "../../../composition/index.js";
import {
    changeThreadConfigs,
    describeImport,
    describeListProblem,
    describeTextProblem,
    fingerprint,
    inspectRecovery,
    lifecycleOf,
    listBackupRevisions,
    planChange,
} from "../../../configuration/index.js";
import type { ImportSource, RecoveryState, ThreadConfig } from "../../../configuration/index.js";
import { REVISION_PREFIX, SOURCE_PASTE, START_FRESH, THREAD_FORM_NAMES } from "../fields/threadFields.js";
import { summaryToken } from "../fields/threadTokens.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import { layOutImport } from "./importForms.js";
import { layOutRecovery } from "./recoveryForms.js";

type Review = Extract<RecoveryState, Readonly<{ kind: "review" }>>;

const REVIEW = "review/";
const RESTART = "restart/";
const STALE = "The backup or thread settings changed. Reopen Sticky Manager threads for a fresh review.";

function blocked(state: RecoveryState): UiResponse | undefined {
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

async function chooseSource(state: Review, context: ThreadsContext, notice?: string): Promise<UiResponse> {
    const revisions = await listBackupRevisions(configurationPorts(context));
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
export async function offerRecovery(context: ThreadsContext): Promise<UiResponse | undefined> {
    const state = await inspectRecovery(configurationPorts(context));
    return state.kind === "review" ? await chooseSource(state, context) : blocked(state);
}

export interface RecoveryRequest {
    readonly source: string;
    readonly yaml: string | undefined;
    readonly moderator: string;
    readonly submitted?: string;
    readonly next?: string | undefined;
}

function importSource(request: RecoveryRequest): ImportSource | undefined {
    if (request.source === START_FRESH) {
        return { kind: "paste", text: "# Start fresh" };
    }
    if (request.source === SOURCE_PASTE) {
        return { kind: "paste", text: request.yaml ?? "" };
    }
    return request.source.startsWith(REVISION_PREFIX)
        ? { kind: "revision", revisionId: request.source.slice(REVISION_PREFIX.length) }
        : undefined;
}

function problemsFor(configs: readonly ThreadConfig[]): readonly string[] {
    const plan = planChange(
        [],
        { kind: "replace", configs, source: "import", revisionId: undefined },
        { at: new Date(), moderator: undefined },
    );
    return plan.kind === "refused" ? plan.problems.map(describeListProblem) : [];
}

interface Preview {
    readonly state: Review;
    readonly request: RecoveryRequest;
    readonly configs: readonly ThreadConfig[];
    readonly textFingerprint: string;
}

function tokenFor(preview: Preview, step: string): string {
    const { state, request, textFingerprint } = preview;
    const source = step + request.source;
    return summaryToken(state.listFingerprint, fingerprint([source, state.revisionId, textFingerprint]), source);
}

async function save(preview: Preview, configs: readonly ThreadConfig[], context: ThreadsContext): Promise<UiResponse> {
    const { request, state } = preview;
    const ports = configurationPorts(context);
    const current = await inspectRecovery(ports);
    if (current.kind !== "review" || current.revisionId !== state.revisionId) {
        return { showToast: STALE };
    }
    const source = importSource(request);
    const outcome = await changeThreadConfigs(
        {
            expected: { kind: "absent" },
            change: {
                kind: "replace",
                source: "import",
                configs,
                revisionId: source?.kind === "revision" ? source.revisionId : undefined,
            },
            dropOwnText: false,
            moderator: request.moderator,
        },
        ports,
    );
    return {
        showToast: outcome.kind === "saved" ? "Saved the reviewed settings. Check Sticky Manager status." : STALE,
    };
}

interface Options {
    readonly paused: readonly ThreadConfig[];
    readonly problems: readonly string[];
    readonly restartProblems: readonly string[];
    readonly canRestart: boolean;
}

function present(preview: Preview, step: string, options: Options): UiResponse {
    const { problems, restartProblems } = options;
    const { request, configs, state } = preview;
    const form = layOutRecovery({
        configs,
        token: tokenFor(preview, step),
        problems,
        restartProblems,
        confirming: step === RESTART,
        revision: state.revisionId,
        source: request.source,
        yaml: request.yaml,
    });
    return { showForm: { name: THREAD_FORM_NAMES.importSummary, form } };
}

function recoveryOptions(configs: readonly ThreadConfig[]): Options {
    const paused = configs.map((config: ThreadConfig): ThreadConfig =>
        lifecycleOf(config) === "running" ? { ...config, enabled: false } : config,
    );
    const problems = problemsFor(paused);
    const restartProblems = problemsFor(configs);
    const canRestart = restartProblems.length === 0 && configs.some((config: ThreadConfig): boolean => config.enabled);
    return { paused, problems, restartProblems, canRestart };
}

async function decide(preview: Preview, context: ThreadsContext): Promise<UiResponse> {
    const options = recoveryOptions(preview.configs);
    if (preview.request.submitted === tokenFor(preview, RESTART) && options.canRestart) {
        return preview.request.next === "confirmRestart"
            ? await save(preview, preview.configs, context)
            : present(preview, REVIEW, options);
    }
    if (preview.request.submitted !== undefined && preview.request.submitted !== tokenFor(preview, REVIEW)) {
        return { showToast: STALE };
    }
    if (
        preview.request.next === "confirmFresh" &&
        preview.request.source === START_FRESH &&
        preview.request.submitted !== undefined
    ) {
        return await save(preview, [], context);
    }
    if (preview.request.next === "restorePaused" && options.problems.length === 0 && options.paused.length > 0) {
        return await save(preview, options.paused, context);
    }
    return present(preview, preview.request.next === "reviewRestart" && options.canRestart ? RESTART : REVIEW, options);
}

async function review(request: RecoveryRequest, state: Review, context: ThreadsContext): Promise<UiResponse> {
    const source = importSource(request);
    if (source === undefined) {
        return { showToast: STALE };
    }
    const summary = await describeImport(source, configurationPorts(context));
    if (summary.kind !== "summary") {
        const notice =
            summary.kind === "unreadableText"
                ? describeTextProblem(summary.problem)
                : "Choose an available backup or paste valid YAML.";
        return await chooseSource(state, context, notice);
    }
    if (summary.listFingerprint !== state.listFingerprint) {
        return { showToast: STALE };
    }
    return await decide(
        { state, request, configs: summary.configs, textFingerprint: summary.textFingerprint },
        context,
    );
}

/** Run only after the same moderator permission check as ordinary Import. */
export async function recover(request: RecoveryRequest, context: ThreadsContext): Promise<UiResponse | undefined> {
    const state = await inspectRecovery(configurationPorts(context));
    const step = [REVIEW, RESTART].find((prefix: string): boolean => request.source.startsWith(prefix));
    if (state.kind !== "review") {
        return blocked(state) ?? (step === undefined ? undefined : { showToast: STALE });
    }
    if (request.submitted !== undefined && step === undefined) {
        return { showToast: STALE };
    }
    return await review({ ...request, source: request.source.slice(step?.length ?? 0) }, state, context);
}
