import { pick } from "lodash";
import type { ThreadConfig } from "../../src/configuration/index.js";
import type { ThreadSettings } from "../../src/configuration/views.js";

// Thread configs for the change planning tests: each named thread running, with a title and body of its own.

export const PLANNED_AT = new Date("2026-11-15T10:02:00Z");
export const MODERATOR_CONTEXT = { at: PLANNED_AT, moderator: "mod_user" };
const COMMENT_CAP = 500;
const RUNNING_LIMIT = 10;

/** A running thread config named `name`, with `overrides`. */
export function thread(name: string, overrides: Partial<ThreadConfig> = {}): ThreadConfig {
    return {
        name,
        enabled: true,
        title: `${name} title`,
        maxComments: COMMENT_CAP,
        body: `${name} body`,
        ...overrides,
    };
}

/** The settings a thread form submits for `config`. */
export function settingsOf(config: ThreadConfig): ThreadSettings {
    return pick(config, [
        "enabled",
        "ended",
        "sunset",
        "title",
        "frequency",
        "postTime",
        "ageLimit",
        "slot",
        "sticky",
        "maxComments",
        "lockOnRefresh",
    ]);
}

/** Ten running thread configs, t0 to t9: as many as may run. */
export const TEN_RUNNING: readonly ThreadConfig[] = Array.from(
    { length: RUNNING_LIMIT },
    (_unused: unknown, index: number): ThreadConfig => thread(`t${String(index)}`),
);
