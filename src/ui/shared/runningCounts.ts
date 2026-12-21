import { lifecycleOf, MAX_RUNNING } from "../../configuration/index.js";
import type { ThreadConfig, ThreadLifecycle } from "../../configuration/index.js";
/** How many threads run, against the limit, and how many are paused and ended: "8 of 10 running, 3 paused, 2 ended." */
export function describeRunning(configs: readonly ThreadConfig[]): string {
    const countOf = (lifecycle: ThreadLifecycle): number =>
        configs.filter((config: ThreadConfig): boolean => lifecycleOf(config) === lifecycle).length;
    const running = countOf("running");
    const ended = countOf("ended");
    const paused = countOf("paused");
    if (running > MAX_RUNNING) {
        return `${String(running)} running; at most ${String(MAX_RUNNING)} can run. Pause or delete ${String(running - MAX_RUNNING)}.`;
    }

    const counts = [
        `${String(running)} of ${String(MAX_RUNNING)} running`,
        ...(paused === 0 ? [] : [`${String(paused)} paused`]),
        ...(ended === 0 ? [] : [`${String(ended)} ended`]),
    ];
    return `${counts.join(", ")}.`;
}
