import { Ajv } from "ajv";
import type { JSONSchemaType } from "ajv";
import { requiredMonthRule } from "./monthly.js";
import type { MonthRule } from "./monthly.js";

/** The wiki page that holds the thread configs. */
export const CONFIG_PAGE = "stickymgr/config";

// Sundays first, so each weekly frequency's index is its getUTCDay() value.
const WEEKLY_FREQUENCIES = [
    "sundays",
    "mondays",
    "tuesdays",
    "wednesdays",
    "thursdays",
    "fridays",
    "saturdays",
] as const;
export const SCHEDULE_FREQUENCIES = ["daily", ...WEEKLY_FREQUENCIES, "monthly"] as const;

/** The frequency of a one-off thread, whose live post is never replaced. */
export const ONE_OFF = "one-off";
const FREQUENCIES = [...SCHEDULE_FREQUENCIES, ONE_OFF] as const;
type Frequency = (typeof FREQUENCIES)[number];

// Thirty days, in hours.
const MAX_AGE_LIMIT_HOURS = 720;
/** A one-off thread's age limit, in whole hours: up to 30 days. */
export const AGE_LIMIT_HOURS = { min: 1, max: MAX_AGE_LIMIT_HOURS } as const;

/** HH:mm, 24-hour, interpreted as UTC. */
export const POST_TIME = /^(?<hours>[01]\d|2[0-3]):(?<minutes>[0-5]\d)$/v;

/** Reddit's community highlights hold six posts, so a thread config's slot is 1 to 6. */
export const MAX_SLOT = 6;

/**
 * One moderator-written definition of a managed thread: a YAML document on the config page.
 * A key left empty in YAML parses as null, and ajv's JSONSchemaType admits null for optional properties, so those
 * keys are typed `| null` — except `frequency`, whose enum does not include null.
 */
export interface ThreadConfig {
    readonly name: string;
    readonly enabled: boolean;
    /** True once the thread has ended; always with enabled false, until Start again. */
    readonly ended?: boolean | null;
    /** True for a recurring thread that ends at its next rotation trigger instead of rotating. */
    readonly sunset?: boolean | null;
    readonly title: string;
    readonly frequency?: Frequency;
    readonly monthly?: string | null;
    readonly postTime?: string | null;
    /** How many hours a one-off thread's live post runs before the thread ends. */
    readonly ageLimit?: number | null;
    readonly sticky?: boolean | null;
    readonly slot?: number | null;
    /** Required for recurring threads; a one-off thread may have an age limit instead. */
    readonly maxComments?: number | null;
    readonly body: string;
    readonly endNote?: string | null;
    /** The distinguished, pinned comment a live post receives when its thread ends. */
    readonly finalNote?: string | null;
    readonly lockOnRefresh?: boolean | null;
}

const threadConfigsSchema: JSONSchemaType<ThreadConfig[]> = {
    type: "array",
    items: {
        type: "object",
        properties: {
            name: { type: "string" },
            enabled: { type: "boolean" },
            ended: { type: "boolean", nullable: true },
            sunset: { type: "boolean", nullable: true },
            title: { type: "string" },
            monthly: { type: "string", nullable: true },
            frequency: { type: "string", enum: [...FREQUENCIES], nullable: true },
            postTime: { type: "string", pattern: POST_TIME.source, nullable: true },
            // Its range is checked by checkOneOffLimits, which words it for the forms and imports alike.
            ageLimit: { type: "integer", nullable: true },
            sticky: { type: "boolean", nullable: true },
            slot: { type: "integer", minimum: 1, maximum: MAX_SLOT, nullable: true },
            maxComments: { type: "integer", minimum: 1, nullable: true },
            body: { type: "string" },
            endNote: { type: "string", nullable: true },
            finalNote: { type: "string", nullable: true },
            lockOnRefresh: { type: "boolean", nullable: true },
        },
        required: ["name", "enabled", "title", "body"],
        additionalProperties: false,
    },
};

const ajv = new Ajv();
const matchesSchema = ajv.compile(threadConfigsSchema);

export type SchemaCheck =
    Readonly<{ kind: "invalid"; errors: string }> | Readonly<{ kind: "valid"; configs: readonly ThreadConfig[] }>;

/** Checks only the shape of a list of thread configs, as stored or as parsed from the config page. */
export function checkThreadConfigSchema(values: unknown): SchemaCheck {
    if (!matchesSchema(values)) {
        return { kind: "invalid", errors: ajv.errorsText(matchesSchema.errors) };
    }

    return { kind: "valid", configs: values };
}

/**
 * Where a thread config's live posts are pinned: in its slot; in the slot the previous live post held (`sticky: true`
 * without a slot); or not at all.
 */
export type Pin =
    Readonly<{ kind: "keepSlot" }> | Readonly<{ kind: "none" }> | Readonly<{ kind: "slot"; slot: number }>;

export function getPin(config: ThreadConfig): Pin {
    if (config.slot != null) {
        return { kind: "slot", slot: config.slot };
    }

    return config.sticky === true ? { kind: "keepSlot" } : { kind: "none" };
}

/**
 * Where a thread is in its life: running (refreshed and rotated), paused (kept as it is, not refreshed) or ended (its
 * live post retired with no replacement, until Start again). Derived from `enabled` and `ended`, never stored. Every
 * reader that decides by it switches on this, so each handles all three. An ended thread stored as enabled, which the
 * checks refuse, reads as ended.
 */
export type ThreadLifecycle = "running" | "paused" | "ended";

export function lifecycleOf(config: Pick<ThreadConfig, "enabled" | "ended">): ThreadLifecycle {
    if (config.ended === true) {
        return "ended";
    }

    return config.enabled ? "running" : "paused";
}

/** Whether the thread config is a one-off thread, whose live post is never replaced. */
export function isOneOff(config: ThreadConfig): boolean {
    return config.frequency === ONE_OFF;
}

/** When a thread config's live post is due for rotation by time: daily, or weekly on a day, at a UTC time. */
export type Schedule =
    | Readonly<{ kind: "monthly"; rule: MonthRule; hours: number; minutes: number }>
    | Readonly<{ kind: "daily"; hours: number; minutes: number }>
    // `weekday` counts from Sunday = 0, as Date.prototype.getUTCDay() does.
    | Readonly<{ kind: "weekly"; weekday: number; hours: number; minutes: number }>;

function parsePostTime(postTime: string): Readonly<{ hours: number; minutes: number }> {
    const groups = POST_TIME.exec(postTime)?.groups;
    const hours = groups?.["hours"];
    const minutes = groups?.["minutes"];
    if (hours === undefined || minutes === undefined) {
        throw new RangeError(`postTime "${postTime}" is not in HH:mm format.`);
    }

    return { hours: Number(hours), minutes: Number(minutes) };
}

/**
 * The thread config's schedule, or undefined for one that rotates only at its comment cap. A one-off thread has none.
 * Throws a RangeError for a postTime that is not HH:mm, which the schema rules out.
 */
export function getSchedule(config: ThreadConfig): Schedule | undefined {
    if (config.frequency === undefined || config.frequency === ONE_OFF || config.postTime == null) {
        return undefined;
    }

    const { hours, minutes } = parsePostTime(config.postTime);
    if (config.frequency === "monthly") {
        return { kind: "monthly", rule: requiredMonthRule(config.monthly), hours, minutes };
    }
    if (config.frequency === "daily") {
        return { kind: "daily", hours, minutes };
    }

    return { kind: "weekly", weekday: WEEKLY_FREQUENCIES.indexOf(config.frequency), hours, minutes };
}

/** The thread form saves settings and lifecycle marks. The text form saves the texts separately. */
export type ThreadSettings = Pick<
    ThreadConfig,
    | "ageLimit"
    | "enabled"
    | "ended"
    | "frequency"
    | "monthly"
    | "lockOnRefresh"
    | "maxComments"
    | "postTime"
    | "slot"
    | "sticky"
    | "sunset"
    | "title"
>;

/** A thread's texts: its live posts' body, the end note left on a retired one, and the final note left when it ends. */
export type ThreadTexts = Pick<ThreadConfig, "body" | "endNote" | "finalNote">;
