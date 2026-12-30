import { MAX_SLOT, ONE_OFF, SCHEDULE_FREQUENCIES } from "../../../configuration/views.js";
import type { ThreadSettings } from "../../../configuration/views.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { FREQUENCY_ONLY_CAP, PIN, THREAD_FIELDS } from "./threadFields.js";
import type { SettingsValues } from "./threadFields.js";
import { CAP_HELP, NOT_OFFERED_NOTICE } from "./threadText.js";

// A thread's settings as the thread and add forms submit them: kept as submitted, so a form shown again carries them,
// and read into a thread config's settings once each choice is one the form offers. The change path's checks decide
// the rest, such as a schedule without a post time.

/** The settings fields of a submission, each as read: untrusted until checked. */
export type SettingsEvent = Readonly<{
    review?: string | undefined;
    title: string | undefined;
    frequency: string | undefined;
    monthly?: string | undefined;
    postTime: string | undefined;
    maxComments: number | undefined;
    ageLimit: number | undefined;
    pin: string | undefined;
    lockOnRefresh: boolean | undefined;
}>;

/** The settings read, all but whether the thread runs and its lifecycle, which the form's Then decides. */
export type SettingsRead =
    | Readonly<{ kind: "invalid"; help: FieldHelp; notice: string | undefined }>
    | Readonly<{ kind: "read"; settings: Omit<ThreadSettings, "enabled" | "ended" | "sunset"> }>;

type Schedule = Pick<ThreadSettings, "frequency" | "postTime">;
type Limits = Pick<ThreadSettings, "ageLimit" | "maxComments">;
type PinSettings = Pick<ThreadSettings, "slot" | "sticky">;

/** The settings as submitted, so a form shown again carries them; a missing choice shows as the form's first. */
export function submittedSettings(event: SettingsEvent): SettingsValues {
    return {
        title: event.title ?? "",
        frequency: event.frequency ?? FREQUENCY_ONLY_CAP,
        ...(event.monthly === undefined ? {} : { monthly: event.monthly }),
        postTime: event.postTime ?? "",
        maxComments: event.maxComments,
        ageLimit: event.ageLimit,
        pin: event.pin ?? PIN.none,
        lockOnRefresh: event.lockOnRefresh === true,
    };
}

/**
 * The schedule chosen, a post time left empty left out; undefined for a frequency the form never offers. Only at the
 * comment cap and One-off have no post time, so one given is dropped.
 */
function readSchedule(frequency: string | undefined, postTime: string | undefined): Schedule | undefined {
    if (frequency === FREQUENCY_ONLY_CAP) {
        return {};
    }

    if (frequency === ONE_OFF) {
        return { frequency: ONE_OFF };
    }

    const scheduled = SCHEDULE_FREQUENCIES.find((candidate: string): boolean => candidate === frequency);
    if (scheduled === undefined) {
        return undefined;
    }

    return postTime === undefined || postTime === "" ? { frequency: scheduled } : { frequency: scheduled, postTime };
}

/** The pin chosen: none, the last live post's slot, or a slot from 1 to 6; undefined for any other choice. */
function readPin(pin: string | undefined): PinSettings | undefined {
    if (pin === PIN.none) {
        return {};
    }

    if (pin === PIN.keep) {
        return { sticky: true };
    }

    const slot = Number(pin);
    return Number.isInteger(slot) && slot >= 1 && slot <= MAX_SLOT && String(slot) === pin
        ? { slot, sticky: true }
        : undefined;
}

function isCap(maxComments: number | undefined): maxComments is number {
    return maxComments !== undefined && Number.isInteger(maxComments) && maxComments >= 1;
}

/**
 * The limits the form can use: a comment cap, a whole number from 1, which a one-off thread may leave empty; and an age
 * limit, kept only for a one-off thread (the checks word one out of range). Undefined when a comment cap is needed.
 */
function readLimits(event: SettingsEvent): Limits | undefined {
    const oneOff = event.frequency === ONE_OFF;
    const ageLimit = oneOff && event.ageLimit !== undefined ? { ageLimit: event.ageLimit } : {};
    if (event.maxComments === undefined && oneOff) {
        return ageLimit;
    }

    return isCap(event.maxComments) ? { maxComments: event.maxComments, ...ageLimit } : undefined;
}

/** The settings submitted, or why the form must be shown again: a choice it never offers, or no usable comment cap. */
export function readSettings(event: SettingsEvent): SettingsRead {
    const schedule = readSchedule(event.frequency, event.postTime);
    const pin = readPin(event.pin);
    if (schedule === undefined || pin === undefined) {
        return { kind: "invalid", help: {}, notice: NOT_OFFERED_NOTICE };
    }

    const limits = readLimits(event);
    if (limits === undefined) {
        return { kind: "invalid", help: { [THREAD_FIELDS.maxComments]: CAP_HELP }, notice: undefined };
    }

    return {
        kind: "read",
        settings: {
            title: event.title ?? "",
            ...limits,
            ...schedule,
            ...(schedule.frequency === "monthly" ? { monthly: event.monthly?.trim().toLowerCase() ?? "" } : {}),
            ...pin,
            ...(event.lockOnRefresh === true ? { lockOnRefresh: true } : {}),
        },
    };
}
