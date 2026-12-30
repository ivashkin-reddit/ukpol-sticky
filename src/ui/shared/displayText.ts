import { formatDistanceStrict } from "date-fns";
// An ISO time to the minute, "2026-04-21T10:00", is its first 16 characters.
const MINUTE_ISO_LENGTH = 16;
/**
 * The most one config problem or failure shows: either can run long, and the log or modmail has it whole. A list is
 * never cut: each of its lines is.
 */
export const MAX_FIELD_TEXT = 500;

/** Preserve the configured rule even in a short month or before the first job. */
export function formatMonthly(rule: string, time: string): string {
    const [ordinal, weekday] = rule.split("-");
    const day = rule === "last" ? "the last day" : `day ${rule}`;
    const when =
        weekday === undefined ? day : `the ${ordinal ?? ""} ${weekday.slice(0, 1).toUpperCase()}${weekday.slice(1)}`;
    return `Monthly on ${when} at ${time} UTC`;
}

/** `at` to the minute in UTC: "2026-04-21 10:00 UTC". */
export function formatUtc(at: Date): string {
    return `${at.toISOString().slice(0, MINUTE_ISO_LENGTH).replace("T", " ")} UTC`;
}

/** `at` in UTC, with how long before or after `now` it is: "2026-04-21 12:30 UTC (in 3 hours)". */
export function formatTime(at: Date, now: Date): string {
    return `${formatUtc(at)} (${formatDistanceStrict(at, now, { addSuffix: true })})`;
}

/** `text`, cut to MAX_FIELD_TEXT characters, ending in an ellipsis, when longer. */
export function cut(text: string): string {
    return text.length > MAX_FIELD_TEXT ? `${text.slice(0, MAX_FIELD_TEXT - 1)}…` : text;
}

/** A form whose identity does not read: no form Sticky Manager shows sends one. */
export const FORM_UNREADABLE_NOTICE = "Sticky Manager could not read that form. Open it again from here.";
