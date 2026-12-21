import { utc } from "@date-fns/utc";
import { format } from "date-fns";
import { uniq } from "lodash";
import { hasNewPostToken } from "./endNoteTemplate.js";
import { monthProblem } from "./monthly.js";
import {
    AGE_LIMIT_HOURS,
    checkThreadConfigSchema,
    getPin,
    isOneOff,
    lifecycleOf,
    MAX_SLOT,
    POST_TIME,
} from "./threadConfig.js";
import type { ThreadConfig } from "./threadConfig.js";
import { findDateToken, MAX_TITLE_LENGTH, renderTitle, titleLengthBound } from "./titleTemplate.js";

// The checks thread configs pass before they are stored: each thread on its own, then the list's names and pins.

// Any instant will do: a date-fns format string is valid or not regardless of the date it formats.
const ANY_INSTANT = 0;

// Reddit's limits, in characters, on what the app writes from a thread config. A thread config's name also appears in
// alert subjects, which modmail caps at 100 characters.
const MAX_NAME_LENGTH = 64;
const MAX_BODY_LENGTH = 40_000;
const MAX_END_NOTE_LENGTH = 10_000;

/** The limits above, for the forms' help text. */
export const THREAD_LIMITS = {
    name: MAX_NAME_LENGTH,
    title: MAX_TITLE_LENGTH,
    body: MAX_BODY_LENGTH,
    endNote: MAX_END_NOTE_LENGTH,
    // A final note is a comment, as an end note is.
    finalNote: MAX_END_NOTE_LENGTH,
} as const;

/** The setting a thread config's invalid value is in, so a form can show the problem beside it. */
export type ThreadField =
    | "monthly"
    | "ageLimit"
    | "body"
    | "endNote"
    | "finalNote"
    | "lifecycle"
    | "maxComments"
    | "name"
    | "pin"
    | "postTime"
    | "title";

/** A reason thread configs cannot be accepted. */
export type ConfigProblem =
    | Readonly<{ kind: "duplicateNames" }>
    | Readonly<{ kind: "incompleteSchedule"; configName: string }>
    | Readonly<{ kind: "invalidDateFormat"; configName: string; dateFormat: string; cause: Readonly<RangeError> }>
    | Readonly<{ kind: "invalidSchema"; errors: string }>
    | Readonly<{ kind: "invalidValue"; configName: string; reason: string; field: ThreadField }>
    | Readonly<{ kind: "sharedSlot"; slot: number; configNames: readonly [string, string] }>
    | Readonly<{ kind: "tooManyPinned"; count: number }>;

export type ThreadConfigsCheck =
    | Readonly<{ kind: "invalid"; problem: ConfigProblem }>
    | Readonly<{ kind: "valid"; configs: readonly ThreadConfig[] }>;

/** A name that could not key a thread config's records, or would not fit in an alert subject. */
function checkName(config: ThreadConfig): ConfigProblem | undefined {
    const { name } = config;
    const configName = name.length > THREAD_LIMITS.name ? `${name.slice(0, THREAD_LIMITS.name)}…` : name;
    if (name.trim() === "") {
        return { kind: "invalidValue", configName, reason: "its name is empty", field: "name" };
    }

    // Live posts are kept in a record keyed by name, where these names would read the record's own properties.
    if (name in Object.prototype) {
        return { kind: "invalidValue", configName, reason: "its name is reserved", field: "name" };
    }

    return name.length > THREAD_LIMITS.name
        ? {
              kind: "invalidValue",
              configName,
              reason: `its name is longer than ${String(THREAD_LIMITS.name)} characters`,
              field: "name",
          }
        : undefined;
}

/** Text that Reddit would refuse to publish. Runs after checkDateToken, since rendering needs a valid date token. */
function checkText(config: ThreadConfig): ConfigProblem | undefined {
    const title = renderTitle(config.title, new Date(ANY_INSTANT));
    const reasons: readonly (readonly [boolean, string, ThreadField])[] = [
        [title.trim() === "", "its title is empty", "title"],
        [
            Math.max(config.title.length, title.length, titleLengthBound(config.title)) > THREAD_LIMITS.title,
            `its title is longer than Reddit's limit of ${String(THREAD_LIMITS.title)} characters`,
            "title",
        ],
        [
            config.body.length > THREAD_LIMITS.body,
            `its body is longer than Reddit's limit of ${THREAD_LIMITS.body.toLocaleString("en")} characters`,
            "body",
        ],
        [
            (config.endNote ?? "").length > THREAD_LIMITS.endNote,
            `its end note is longer than Reddit's limit of ${THREAD_LIMITS.endNote.toLocaleString("en")} characters for a comment`,
            "endNote",
        ],
        [
            (config.finalNote ?? "").length > THREAD_LIMITS.finalNote,
            `its final note is longer than Reddit's limit of ${THREAD_LIMITS.finalNote.toLocaleString("en")} characters for a comment`,
            "finalNote",
        ],
    ];
    const found = reasons.find(([applies]: readonly [boolean, string, ThreadField]): boolean => applies);
    if (found === undefined) {
        return undefined;
    }

    const [, reason, field] = found;
    return { kind: "invalidValue", configName: config.name, reason, field };
}

/** A refused value of one thread config, beside the field it is in. */
function invalid(config: ThreadConfig, reason: string, field: ThreadField): ConfigProblem {
    return { kind: "invalidValue", configName: config.name, reason, field };
}

/**
 * A frequency and a post time come together; an empty post time, as a form leaves it, is none. A one-off thread has
 * no schedule, so no post time.
 */
function checkSchedulePair(config: ThreadConfig): ConfigProblem | undefined {
    const issue = monthProblem(config.frequency === "monthly", config.monthly);
    if (issue !== undefined) {
        return invalid(config, issue, "monthly");
    }
    const hasPostTime = config.postTime != null && config.postTime !== "";
    if (isOneOff(config)) {
        return hasPostTime ? invalid(config, "a one-off thread has no post time", "postTime") : undefined;
    }

    const hasFrequency = config.frequency !== undefined;
    return hasFrequency === hasPostTime ? undefined : { kind: "incompleteSchedule", configName: config.name };
}

/** A post time is HH:mm, 24-hour, in UTC. The schema checks it too; this words it for the forms. */
function checkPostTime(config: ThreadConfig): ConfigProblem | undefined {
    return config.postTime == null || config.postTime === "" || POST_TIME.test(config.postTime)
        ? undefined
        : {
              kind: "invalidValue",
              configName: config.name,
              reason: "its post time is not a 24-hour UTC time such as 16:00",
              field: "postTime",
          };
}

function checkDateToken(config: ThreadConfig): ConfigProblem | undefined {
    const token = findDateToken(config.title);
    if (token === undefined) {
        return undefined;
    }

    try {
        format(ANY_INSTANT, token.dateFormat, { in: utc });
        return undefined;
    } catch (error: unknown) {
        // date-fns reports an unusable format string with a RangeError; anything else is a fault, not a config problem.
        if (!(error instanceof RangeError)) {
            throw error;
        }

        return { kind: "invalidDateFormat", configName: config.name, dateFormat: token.dateFormat, cause: error };
    }
}

/** A slot asks for pinning, so it cannot stand beside sticky turned off. */
function checkSlot(config: ThreadConfig): ConfigProblem | undefined {
    return config.slot != null && config.sticky === false
        ? invalid(config, "it sets a slot but turns sticky off", "pin")
        : undefined;
}

function isAgeLimit(hours: number): boolean {
    return Number.isInteger(hours) && hours >= AGE_LIMIT_HOURS.min && hours <= AGE_LIMIT_HOURS.max;
}

/** A recurring thread rotates at its comment cap, so it needs one; only a one-off thread has an age limit. */
function checkRecurringLimits(config: ThreadConfig): ConfigProblem | undefined {
    if (config.ageLimit != null) {
        return invalid(config, "only a one-off thread has an age limit", "ageLimit");
    }

    return config.maxComments == null ? invalid(config, "it has no comment cap", "maxComments") : undefined;
}

/** A one-off thread ends at its age limit or comment cap, so it needs at least one. */
function checkOneOffLimits(config: ThreadConfig): ConfigProblem | undefined {
    const { ageLimit, maxComments } = config;
    if (ageLimit != null && !isAgeLimit(ageLimit)) {
        const range = `${String(AGE_LIMIT_HOURS.min)} to ${String(AGE_LIMIT_HOURS.max)}`;
        return invalid(config, `its age limit is not a whole number of hours from ${range}`, "ageLimit");
    }

    return ageLimit == null && maxComments == null
        ? invalid(config, "a one-off thread needs an age limit, a comment cap or both", "maxComments")
        : undefined;
}

function checkLimits(config: ThreadConfig): ConfigProblem | undefined {
    return isOneOff(config) ? checkOneOffLimits(config) : checkRecurringLimits(config);
}

/** An ended thread is not running; a sunset belongs to a running or paused recurring thread. */
function checkLifecycle(config: ThreadConfig): ConfigProblem | undefined {
    if (config.ended === true && config.enabled) {
        return invalid(config, "it is ended, so it cannot be running; start it again instead", "lifecycle");
    }

    const canSunset = !isOneOff(config) && config.ended !== true;
    return config.sunset === true && !canSunset
        ? invalid(config, "only a running or paused recurring thread can have a sunset", "lifecycle")
        : undefined;
}

/** Only an end note links the new post: an ending has none. */
function checkFinalNote(config: ThreadConfig): ConfigProblem | undefined {
    return hasNewPostToken(config.finalNote ?? "")
        ? invalid(config, "its final note has a {{new post}} link, but an ending has no new post", "finalNote")
        : undefined;
}

/**
 * Each slot belongs to one running thread config, and Reddit holds six highlights, so at most six running thread
 * configs are pinned: a seventh would unpin another at every rotation.
 */
function checkPins(configs: readonly ThreadConfig[]): ConfigProblem | undefined {
    const pinned = configs.filter(
        (config): boolean => lifecycleOf(config) === "running" && getPin(config).kind !== "none",
    );
    const bySlot = new Map<number, string>();
    for (const config of pinned) {
        if (config.slot != null) {
            const earlier = bySlot.get(config.slot);
            if (earlier !== undefined) {
                return { kind: "sharedSlot", slot: config.slot, configNames: [earlier, config.name] };
            }

            bySlot.set(config.slot, config.name);
        }
    }

    return pinned.length > MAX_SLOT ? { kind: "tooManyPinned", count: pinned.length } : undefined;
}

/**
 * The first problem in one thread config on its own: its name, schedule, post time, date token, text, slot, limits,
 * lifecycle and final note.
 */
export function firstThreadProblem(config: ThreadConfig): ConfigProblem | undefined {
    return (
        checkName(config) ??
        checkSchedulePair(config) ??
        checkPostTime(config) ??
        checkDateToken(config) ??
        checkText(config) ??
        checkSlot(config) ??
        checkLimits(config) ??
        checkLifecycle(config) ??
        checkFinalNote(config)
    );
}

/**
 * Checks thread configs read from text: the schema, then each thread config on its own in list order, then that names
 * are unique, then the pins. The first problem found is the one reported. A stored copy is checked against the schema
 * alone, so it stays readable.
 */
function firstConfigProblem(configs: readonly ThreadConfig[]): ConfigProblem | undefined {
    for (const config of configs) {
        const problem = firstThreadProblem(config);
        if (problem !== undefined) {
            return problem;
        }
    }

    const namesAreUnique = uniq(configs.map((config): string => config.name)).length === configs.length;
    return namesAreUnique ? checkPins(configs) : { kind: "duplicateNames" };
}

export function checkThreadConfigs(values: readonly unknown[]): ThreadConfigsCheck {
    const schemaCheck = checkThreadConfigSchema(values);
    if (schemaCheck.kind === "invalid") {
        return { kind: "invalid", problem: { kind: "invalidSchema", errors: schemaCheck.errors } };
    }

    const problem = firstConfigProblem(schemaCheck.configs);
    return problem === undefined ? schemaCheck : { kind: "invalid", problem };
}
