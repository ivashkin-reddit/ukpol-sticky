import { failureKind } from "../../../diagnostics/index.js";
import type { ChangeEffects } from "../../domain/changeEntry.js";
import type { ChangePlan, ThreadChange } from "../../domain/threadChange.js";
import type { ConfigurationPorts } from "../../ports.js";
import { checkRunningCount } from "../health/runningCount.js";
import type { RunningCountPorts } from "../health/runningCount.js";
import { describeRefreshReason } from "./describeConfigSave.js";

type Planned = Extract<ChangePlan, Readonly<{ kind: "planned" }>>;
export type FollowUpPorts = RunningCountPorts &
    Pick<ConfigurationPorts, "backupWrites" | "threadRefreshes" | "unreadableAlert">;
type FollowUpRequest = Readonly<{ change: ThreadChange; dropOwnText: boolean }>;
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

/** Runs one step after the commit; a failure is logged, not thrown: the change is saved, and the hourly check recovers. */
async function followUp(what: string, step: () => Promise<void>): Promise<void> {
    try {
        await step();
    } catch (error: unknown) {
        console.error(`${what} failed after a saved change; the hourly refresh check recovers:`, failureKind(error));
    }
}

/** Deleted threads forgotten, and paused threads' refreshes stopped. */
async function forgetAndStop(effects: ChangeEffects, ports: FollowUpPorts): Promise<void> {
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
async function requestRefreshes(request: FollowUpRequest, plan: Planned, ports: FollowUpPorts): Promise<void> {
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
export async function afterCommit(request: FollowUpRequest, plan: Planned, ports: FollowUpPorts): Promise<void> {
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
