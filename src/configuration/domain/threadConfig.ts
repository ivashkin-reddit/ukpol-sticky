import { Ajv } from "ajv";
import type { JSONSchemaType } from "ajv";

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
export const SCHEDULE_FREQUENCIES = ["daily", ...WEEKLY_FREQUENCIES] as const;
type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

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
    readonly title: string;
    readonly frequency?: ScheduleFrequency;
    readonly postTime?: string | null;
    readonly sticky?: boolean | null;
    readonly slot?: number | null;
    readonly maxComments: number;
    readonly body: string;
    readonly endNote?: string | null;
    readonly lockOnRefresh?: boolean | null;
}

const threadConfigsSchema: JSONSchemaType<ThreadConfig[]> = {
    type: "array",
    items: {
        type: "object",
        properties: {
            name: { type: "string" },
            enabled: { type: "boolean" },
            title: { type: "string" },
            frequency: { type: "string", enum: [...SCHEDULE_FREQUENCIES], nullable: true },
            postTime: { type: "string", pattern: POST_TIME.source, nullable: true },
            sticky: { type: "boolean", nullable: true },
            slot: { type: "integer", minimum: 1, maximum: MAX_SLOT, nullable: true },
            maxComments: { type: "integer", minimum: 1 },
            body: { type: "string" },
            endNote: { type: "string", nullable: true },
            lockOnRefresh: { type: "boolean", nullable: true },
        },
        required: ["name", "enabled", "title", "maxComments", "body"],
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

/** When a thread config's live post is due for rotation by time: daily, or weekly on a day, at a UTC time. */
export type Schedule =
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
 * The thread config's schedule, or undefined for one that rotates only at its comment cap.
 * Throws a RangeError for a postTime that is not HH:mm, which the schema rules out.
 */
export function getSchedule(config: ThreadConfig): Schedule | undefined {
    if (config.frequency === undefined || config.postTime == null) {
        return undefined;
    }

    const { hours, minutes } = parsePostTime(config.postTime);
    if (config.frequency === "daily") {
        return { kind: "daily", hours, minutes };
    }

    return { kind: "weekly", weekday: WEEKLY_FREQUENCIES.indexOf(config.frequency), hours, minutes };
}
