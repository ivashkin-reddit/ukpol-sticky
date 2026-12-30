import { lifecycleOf } from "./threadConfig.js";
import type { ThreadConfig } from "./threadConfig.js";

export type RestoreAction = "restorePaused" | "again" | "reviewRestart" | "confirmRestart" | "confirmFresh";

export function restoreCandidates(
    configs: readonly ThreadConfig[],
): Readonly<{ paused: readonly ThreadConfig[]; names: readonly string[] }> {
    const names: string[] = [];
    const paused = configs.map((config: ThreadConfig): ThreadConfig => {
        if (lifecycleOf(config) !== "running") {
            return config;
        }
        names.push(config.name);
        return { ...config, enabled: false };
    });
    return { paused, names };
}

export function offeredActions(
    options: Readonly<{ fresh: boolean; restart: boolean; canPause: boolean; canRestart: boolean }>,
): readonly RestoreAction[] {
    if (options.fresh) {
        return ["again", "confirmFresh"];
    }
    if (options.restart && options.canRestart) {
        return ["again", "confirmRestart"];
    }
    const actions: RestoreAction[] = ["again"];
    if (options.canPause) {
        actions.unshift("restorePaused");
    }
    if (options.canRestart) {
        actions.push("reviewRestart");
    }
    return actions;
}
