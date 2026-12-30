import { lastChangeOf } from "../../changes/index.js";
import type { Change } from "../../changes/index.js";
import type { ConfigSaveEntry, ChangeEffects } from "../domain/changeEntry.js";
import { fingerprint } from "../domain/fingerprint.js";
import type { ListProblem } from "../domain/listProblems.js";
import type { ChangePlan, ThreadChange } from "../domain/threadChange.js";
import type { ThreadConfig } from "../domain/threadConfig.js";
import type { ConfigurationPorts, ListTransaction, StoredList } from "../ports.js";
import { describeRefreshReason, describeSaved } from "./changeLog.js";
import { planChange } from "./evaluate.js";
import { checkRunningCount } from "./runningCount.js";
import type { RunningCountPorts } from "./runningCount.js";

// Every change to the stored thread configs goes through here: a form's save, an import, a restore and the config
// page's last revision. One transaction writes the list and its change history entry; what follows (refreshes, the
// backup page's write, the over-ten alert) is logged if it fails and caught up by the hourly check.

export type ChangePathPorts = RunningCountPorts &
    Pick<
        ConfigurationPorts,
        "backupWrites" | "changeHistory" | "threadConfigStore" | "threadRefreshes" | "unreadableAlert"
    >;

const MAX_ATTEMPTS = 3;
/** Who the logs name for a change no moderator made. */
const APP_NAME = "Sticky Manager";

/** What the request expects the stored list to hold, as the form or summary it came from saw it. */
export type Expectation =
    | Readonly<{ kind: "absent" }>
    | Readonly<{ kind: "list"; fingerprint: string }>
    | Readonly<{ kind: "none" }>
    | Readonly<{ kind: "thread"; configName: string; fingerprint: string }>;

export interface ChangeRequest {
    readonly change: ThreadChange;
    readonly expected: Expectation;
    /** Undefined for the app's own changes. */
    readonly moderator: string | undefined;
    /** Forget the live post's own text before its refresh: the moderator chose to replace it with the new body. */
    readonly dropOwnText: boolean;
}

export type ChangeOutcome =
    | Readonly<{ kind: "busy" }>
    | Readonly<{ kind: "conflict"; current: ThreadConfig | undefined; lastChange: Change | undefined }>
    | Readonly<{ kind: "refused"; problems: readonly ListProblem[] }>
    | Readonly<{ kind: "repeated" }>
    | Readonly<{ kind: "saved"; entry: ConfigSaveEntry; warnings: readonly ListProblem[] }>
    | Readonly<{ kind: "stale" }>
    | Readonly<{ kind: "unchanged" }>
    | Readonly<{ kind: "unreadable" }>;

type Planned = Extract<ChangePlan, Readonly<{ kind: "planned" }>>;
type Decision = ChangeOutcome | Readonly<{ kind: "commit"; plan: Planned }>;

function changedThread(change: ThreadChange): string | undefined {
    switch (change.kind) {
        case "add":
            return change.config.name;
        case "pauseAll":
        case "replace":
            return undefined;
        case "delete":
        case "edit":
        case "editText":
        case "end":
            return change.configName;
    }
}

function configsOf(list: StoredList): readonly ThreadConfig[] {
    return list.kind === "readable" ? list.configs : [];
}

function planFor(request: ChangeRequest, configs: readonly ThreadConfig[]): ChangePlan {
    return planChange(configs, request.change, {
        at: new Date(),
        moderator: request.moderator,
        initialiseEmpty:
            request.expected.kind === "absent" &&
            request.change.kind === "replace" &&
            request.change.source === "import" &&
            request.change.configs.length === 0,
    });
}

/**
 * When the form's thread changed since it opened: a repeated delivery of a change already made finds the list as that
 * change left it, and answers as such; anything else is a conflict naming who changed the thread last.
 */
async function checkThreadExpectation(
    request: ChangeRequest,
    configs: readonly ThreadConfig[],
    ports: ChangePathPorts,
): Promise<ChangeOutcome | undefined> {
    const { expected } = request;
    if (expected.kind !== "thread") {
        return undefined;
    }

    const current = configs.find((config: ThreadConfig): boolean => config.name === expected.configName);
    if (current !== undefined && fingerprint(current) === expected.fingerprint) {
        return undefined;
    }

    const repeated =
        (current === undefined && request.change.kind === "delete") || planFor(request, configs).kind === "unchanged";
    if (repeated) {
        return { kind: "repeated" };
    }

    return {
        kind: "conflict",
        current,
        lastChange: lastChangeOf(expected.configName, await ports.changeHistory.all()),
    };
}

/** Whether the stored list is still what the request expects; the outcome to answer when it is not. */
async function checkExpectation(
    request: ChangeRequest,
    transaction: ListTransaction,
    ports: ChangePathPorts,
): Promise<ChangeOutcome | undefined> {
    const { expected } = request;
    switch (expected.kind) {
        case "thread":
            return await checkThreadExpectation(request, configsOf(transaction.list), ports);
        case "list":
            return transaction.listFingerprint === expected.fingerprint ? undefined : { kind: "stale" };
        case "absent":
            return transaction.list.kind === "absent" ? undefined : { kind: "stale" };
        case "none":
            return undefined;
    }
}

async function protectedPlan(plan: Planned, prior: readonly ThreadConfig[], ports: ChangePathPorts): Promise<Decision> {
    for (const configName of await ports.threadRefreshes.pendingWrites()) {
        const before = prior.find((item: ThreadConfig): boolean => item.name === configName);
        const after = plan.configs.find((item: ThreadConfig): boolean => item.name === configName);
        if (
            fingerprint(before) !== fingerprint(after) &&
            (before === undefined || fingerprint({ ...before, enabled: false }) !== fingerprint(after))
        ) {
            return { kind: "refused", problems: [{ kind: "pendingWrite", configName }] };
        }
    }
    return { kind: "commit", plan };
}
async function decide(request: ChangeRequest, transaction: ListTransaction, ports: ChangePathPorts): Promise<Decision> {
    if (transaction.list.kind === "unreadable" && request.change.kind !== "replace") {
        return { kind: "unreadable" };
    }

    const mismatch = await checkExpectation(request, transaction, ports);
    if (mismatch !== undefined) {
        return mismatch;
    }

    const plan = planFor(request, configsOf(transaction.list));
    if (plan.kind === "planned") {
        return await protectedPlan(plan, configsOf(transaction.list), ports);
    }

    // An add the list already holds exactly is a repeated submission of it.
    return plan.kind === "unchanged" && request.change.kind === "add" ? { kind: "repeated" } : plan;
}

/** Runs one step after the commit; a failure is logged, not thrown: the change is saved, and the hourly check recovers. */
async function followUp(what: string, step: () => Promise<void>): Promise<void> {
    try {
        await step();
    } catch (error: unknown) {
        console.error(`${what} failed after a saved change; the hourly refresh check recovers:`, error);
    }
}

/** Deleted threads forgotten, and paused threads' refreshes stopped. */
async function forgetAndStop(effects: ChangeEffects, ports: ChangePathPorts): Promise<void> {
    if (effects.forget.length > 0) {
        await followUp("Forgetting deleted thread configs", async (): Promise<void> => {
            await ports.threadRefreshes.forget(effects.forget);
        });
    }

    await Promise.all(
        effects.stop.map(async (configName: string): Promise<void> => {
            await followUp(`Stopping the refreshes of paused thread config ${configName}`, async (): Promise<void> => {
                await ports.threadRefreshes.stop(configName);
            });
        }),
    );
}

/** Refreshes of the running threads the change touched, the live post's own text forgotten first when asked. */
async function requestRefreshes(request: ChangeRequest, plan: Planned, ports: ChangePathPorts): Promise<void> {
    const thread = changedThread(request.change);
    if (request.dropOwnText && thread !== undefined) {
        await followUp(`Forgetting the own text of thread config ${thread}'s live post`, async (): Promise<void> => {
            await ports.threadRefreshes.dropOwnText(thread);
        });
    }

    const reason = describeRefreshReason(plan.entry);
    await Promise.all(
        plan.effects.refresh.map(async (configName: string): Promise<void> => {
            await followUp(`Requesting a refresh of thread config ${configName}`, async (): Promise<void> => {
                await ports.threadRefreshes.request(configName, reason);
            });
        }),
    );
}

/**
 * Every follow-up, started at once: none needs another's result. The threads a change refreshes, stops and forgets
 * are never the same thread (describeEffects), so their scheduler work never touches one thread's jobs twice; the
 * backup page is written by a job of its own (BackupWrites), so the answer never waits for the wiki.
 */
async function follow(request: ChangeRequest, plan: Planned, ports: ChangePathPorts): Promise<void> {
    await Promise.all([
        // The list is readable again, so a later breakage alerts moderators again.
        followUp("Releasing the unreadable-config alert", async (): Promise<void> => {
            await ports.unreadableAlert.release();
        }),
        forgetAndStop(plan.effects, ports),
        requestRefreshes(request, plan, ports),
        followUp("Requesting the backup page's write", async (): Promise<void> => {
            await ports.backupWrites.request();
        }),
        followUp("Checking the number of running threads", async (): Promise<void> => {
            await checkRunningCount(ports);
        }),
    ]);
}

/** A committed change: logged, followed up, and answered. */
async function saved(request: ChangeRequest, plan: Planned, ports: ChangePathPorts): Promise<ChangeOutcome> {
    console.log(describeSaved(plan));
    await follow(request, plan, ports);
    return { kind: "saved", entry: plan.entry, warnings: plan.warnings };
}

async function attempt(request: ChangeRequest, ports: ChangePathPorts): Promise<ChangeOutcome | "retry"> {
    const transaction = await ports.threadConfigStore.begin();
    const decision = await decide(request, transaction, ports);
    if (decision.kind !== "commit") {
        await transaction.abandon();
        return decision;
    }

    const { plan } = decision;
    const committed = await transaction.commit(plan.configs, plan.entry);
    return committed === "conflict" ? "retry" : await saved(request, plan, ports);
}

async function attemptUpTo(
    request: ChangeRequest,
    ports: ChangePathPorts,
    attemptsLeft: number,
): Promise<ChangeOutcome> {
    const outcome = await attempt(request, ports);
    if (outcome !== "retry") {
        return outcome;
    }

    if (attemptsLeft <= 1) {
        const who = request.moderator === undefined ? APP_NAME : `u/${request.moderator}`;
        console.warn(
            `Gave up ${who}'s change after ${String(MAX_ATTEMPTS)} attempts: other changes kept landing first.`,
        );
        return { kind: "busy" };
    }

    return await attemptUpTo(request, ports, attemptsLeft - 1);
}

/**
 * Makes one change to the stored thread configs: reads the list under a watch, checks the request's expectation (a
 * repeated submission answers as such, a conflict names who changed the thread), plans it, and commits the list and
 * its change history entry together, starting again when another write landed first, up to three attempts.
 */
export async function changeThreadConfigs(request: ChangeRequest, ports: ChangePathPorts): Promise<ChangeOutcome> {
    return await attemptUpTo(request, ports, MAX_ATTEMPTS);
}
