import { alertOnce } from "../../../notifications/index.js";
import { MAX_RUNNING } from "../../domain/listProblems.js";
import { lifecycleOf } from "../../domain/threadConfig.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { ConfigurationPorts } from "../../ports.js";

// At most ten threads run at once. The upgrade can leave more running; moderators are alerted until they are ten.

export type RunningCountPorts = Pick<ConfigurationPorts, "notifyModerators" | "tooManyRunningAlert"> &
    Readonly<{ threadConfigStore: Pick<ConfigurationPorts["threadConfigStore"], "read"> }>;

/**
 * Alerts moderators once while more than ten threads run, as the upgrade can leave the list, and lets go of the
 * alert's latch at ten or fewer, so the next time it happens alerts them again.
 */
export async function checkRunningCount(ports: RunningCountPorts): Promise<void> {
    const { list } = await ports.threadConfigStore.read();
    if (list.kind !== "readable") {
        return;
    }

    const running = list.configs.filter((config: ThreadConfig): boolean => lifecycleOf(config) === "running").length;
    if (running <= MAX_RUNNING) {
        await ports.tooManyRunningAlert.release();
        return;
    }

    console.warn(`${String(running)} managed threads are running; at most ${String(MAX_RUNNING)} can run.`);
    await alertOnce(
        { latch: ports.tooManyRunningAlert, notifyModerators: ports.notifyModerators },
        {
            subject: `Sticky Manager is running more than ${String(MAX_RUNNING)} managed threads`,
            bodyMarkdown: [
                `Sticky Manager is running ${String(running)} managed threads, more than the ${String(MAX_RUNNING)} it allows. Pause or delete ${String(running - MAX_RUNNING)} of them in the subreddit's mod menu: Sticky Manager threads.`,
                "Until then, no thread can be added running or resumed.",
            ].join("\n\n"),
        },
        "that too many threads are running",
    );
}
