import { getPin } from "../configuration/index.js";
import type { ThreadConfig } from "../configuration/index.js";
import { refreshOrder } from "./domain/rotationRules.js";

/** The running thread configs, in refresh order: pinned first, otherwise in list order. */
export function inRefreshOrder(configs: readonly ThreadConfig[]): readonly ThreadConfig[] {
    return refreshOrder(configs, (config: ThreadConfig): boolean => getPin(config).kind !== "none");
}
