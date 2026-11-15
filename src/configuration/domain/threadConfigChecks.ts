import { format } from "date-fns";
import { uniq } from "lodash";
import { checkThreadConfigSchema, getPin, MAX_SLOT, POST_TIME } from "./threadConfig.js";
import type { ThreadConfig } from "./threadConfig.js";
import { findDateToken, renderTitle } from "./titleTemplate.js";

// The checks thread configs pass before they are stored: each thread on its own, then the list's names and pins.

// Any instant will do: a date-fns format string is valid or not regardless of the date it formats.
const ANY_INSTANT = 0;

// Reddit's limits, in characters, on what the app writes from a thread config. A thread config's name also appears in
// alert subjects, which modmail caps at 100 characters.
const MAX_NAME_LENGTH = 64;
const MAX_TITLE_LENGTH = 300;
const MAX_BODY_LENGTH = 40_000;
const MAX_END_NOTE_LENGTH = 10_000;

/** The limits above, for the forms' help text. */
export const THREAD_LIMITS = {
    name: MAX_NAME_LENGTH,
    title: MAX_TITLE_LENGTH,
    body: MAX_BODY_LENGTH,
    endNote: MAX_END_NOTE_LENGTH,
} as const;

/** The setting a thread config's invalid value is in, so a form can show the problem beside it. */
export type ThreadField = "body" | "endNote" | "name" | "pin" | "postTime" | "title";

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
            Math.max(config.title.length, title.length) > THREAD_LIMITS.title,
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
    ];
    const found = reasons.find(([applies]: readonly [boolean, string, ThreadField]): boolean => applies);
    if (found === undefined) {
        return undefined;
    }

    const [, reason, field] = found;
    return { kind: "invalidValue", configName: config.name, reason, field };
}

/** A frequency and a post time come together; an empty post time, as a form leaves it, is none. */
function checkSchedulePair(config: ThreadConfig): ConfigProblem | undefined {
    const hasFrequency = config.frequency !== undefined;
    const hasPostTime = config.postTime != null && config.postTime !== "";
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
        format(ANY_INSTANT, token.dateFormat);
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
        ? { kind: "invalidValue", configName: config.name, reason: "it sets a slot but turns sticky off", field: "pin" }
        : undefined;
}

/**
 * Each slot belongs to one enabled thread config, and Reddit holds six highlights, so at most six enabled thread
 * configs are pinned: a seventh would unpin another at every rotation.
 */
function checkPins(configs: readonly ThreadConfig[]): ConfigProblem | undefined {
    const pinned = configs.filter((config): boolean => config.enabled && getPin(config).kind !== "none");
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

/** The first problem in one thread config on its own: its name, schedule, post time, date token, text and slot. */
export function firstThreadProblem(config: ThreadConfig): ConfigProblem | undefined {
    return (
        checkName(config) ??
        checkSchedulePair(config) ??
        checkPostTime(config) ??
        checkDateToken(config) ??
        checkText(config) ??
        checkSlot(config)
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
