import { getSchedule, isOneOff } from "../../configuration/index.js";
import type { ThreadConfig } from "../../configuration/index.js";
import type { DueTriggers } from "../domain/rotationRules.js";

// What a thread config's live post is due at, read from the thread config: the rules in domain/ take it as given.

/** What the thread config does when its live post is due: rotate, end instead (a sunset), or end (a one-off thread). */
function onDueOf(config: ThreadConfig): DueTriggers["onDue"] {
    if (isOneOff(config)) {
        return "end";
    }

    return config.sunset === true ? "sunset" : "rotate";
}

/** What makes the thread config's live post due, and what it does then. */
export function triggersOf(config: ThreadConfig): DueTriggers {
    return {
        schedule: getSchedule(config),
        commentCap: config.maxComments ?? undefined,
        ageLimit: isOneOff(config) ? (config.ageLimit ?? undefined) : undefined,
        onDue: onDueOf(config),
    };
}

/** Whether the thread config's live post is due by time: a schedule, or a one-off thread's age limit. */
export function hasDueTime(config: ThreadConfig): boolean {
    const triggers = triggersOf(config);
    return triggers.schedule !== undefined || triggers.ageLimit !== undefined;
}
