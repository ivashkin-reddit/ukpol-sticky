import { utc } from "@date-fns/utc";
import { format } from "date-fns";

export const INVALID_PUBLICATION_TITLE =
    "Title is empty or longer than 300 characters after date formatting. Edit the title before retrying.";

export const MAX_TITLE_LENGTH = 300;

// A title may contain one token such as `{{date yyyy-MM-dd}}`; the text after "date " is a date-fns format string.
const DATE_TOKEN = /\{\{date (?<dateFormat>.+)\}\}/v;

export interface DateToken {
    readonly text: string;
    readonly dateFormat: string;
}

export function findDateToken(title: string): DateToken | undefined {
    const match = DATE_TOKEN.exec(title);
    const dateFormat = match?.groups?.["dateFormat"];
    if (match === null || dateFormat === undefined) {
        return undefined;
    }

    return { text: match[0], dateFormat };
}

export function renderTitle(title: string, now: Date): string {
    const token = findDateToken(title);
    if (token === undefined) {
        return title;
    }

    // A replacer function, so `$` sequences in the formatted date are not read as replacement patterns.
    return title.replace(token.text, (): string => format(now, token.dateFormat, { in: utc }));
}

// English weekday and month names are longest on Wednesday and in September. A two-digit numeric
// month needs a second date. Take each field's width separately so mixed formats are covered too.
const LONG_NAMES = new Date("2026-09-30T23:59:59.999Z");
const LONG_NUMBERS = new Date("2026-12-30T23:59:59.999Z");
const CALENDAR_FIELDS = /''|'(?:''|[^'])*'|do|d+|M+|L+|E+|y+|[^'A-Za-z]/gv;

/** For other date-fns formats the publication check remains authoritative. */
export function titleLengthBound(title: string): number {
    const token = findDateToken(title);
    if (token === undefined) {
        return title.length;
    }
    const fields = token.dateFormat.match(CALENDAR_FIELDS) ?? [];
    if (fields.join("") !== token.dateFormat) {
        return Math.max(renderTitle(title, LONG_NAMES).length, renderTitle(title, LONG_NUMBERS).length);
    }
    let length = title.length - token.text.length;
    for (const field of fields) {
        length += Math.max(
            format(LONG_NAMES, field, { in: utc }).length,
            format(LONG_NUMBERS, field, { in: utc }).length,
        );
    }
    return length;
}

/** Check the actual publication, including legacy templates and uncommon formats. */
export function publicationTitle(title: string, now: Date): string {
    const rendered = renderTitle(title, now);
    if (rendered.trim() === "" || rendered.length > MAX_TITLE_LENGTH) {
        throw new Error(INVALID_PUBLICATION_TITLE);
    }
    return rendered;
}
