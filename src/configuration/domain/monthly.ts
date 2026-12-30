export type MonthRule = Readonly<{ day: number }> | Readonly<{ weekday: number; week: number | "last" }>;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ORDINALS = ["first", "second", "third", "fourth"];
const LONGEST_MONTH = 31;
function ordinalRule(value: string): MonthRule | undefined {
    const [ordinal, day, extra] = value.split("-");
    const weekday = WEEKDAYS.indexOf(day ?? "");
    if (weekday < 0 || extra !== undefined) {
        return undefined;
    }
    if (ordinal === "last") {
        return { weekday, week: "last" };
    }
    const week = ORDINALS.indexOf(ordinal ?? "");
    return week < 0 ? undefined : { weekday, week };
}

export function monthRule(value: string | null | undefined): MonthRule | undefined {
    if (value == null) {
        return undefined;
    }
    if (value === "last") {
        return { day: LONGEST_MONTH };
    }
    if (/^(?:[1-9]|[12]\d|3[01])$/v.test(value)) {
        return { day: Number(value) };
    }
    return ordinalRule(value);
}

export function requiredMonthRule(value: string | null | undefined): MonthRule {
    const rule = monthRule(value);
    if (rule === undefined) {
        throw new RangeError("Invalid monthly schedule.");
    }
    return rule;
}
export function monthProblem(monthly: boolean, value: string | null | undefined): string | undefined {
    if (!monthly) {
        return value == null ? undefined : "only monthly threads have a monthly rule";
    }
    return monthRule(value) === undefined
        ? "choose a day from 1 to 31, last, or an ordinal weekday such as first-monday or last-sunday"
        : undefined;
}
