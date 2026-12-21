import { stringify } from "yaml";
import type { ThreadConfig } from "../domain/threadConfig.js";

// The backup page's format: a comment header, then each thread config as a YAML document in the config page's format,
// so Import, a restore and the config page's last revision all read it with readThreadConfigsText.

export const BACKUP_SIGNATURE = "# Sticky Manager's backup of its thread configs.";
export const BACKUP_PAGE = "stickymgr/backup";
/** The longest backup page the app writes; the probe wrote 524,289 characters. */
export const MAX_BACKUP_LENGTH = 500_000;
/** Reserved for the header within MAX_BACKUP_LENGTH; the header's description is cut to fit. */
export const HEADER_ALLOWANCE = 1000;
/** The longest text Import reads: a whole backup page. */
export const MAX_PASTE_LENGTH = 500_000;
/** Below Reddit's limit on a revision reason, which refused 300 characters. */
export const MAX_REASON_LENGTH = 250;
// Leaves the header's fixed lines room within HEADER_ALLOWANCE.
const MAX_WHAT_LENGTH = 600;
const ELLIPSIS = "…";
const CLOSING_LINE = "# End of the backup.";
// "2026-11-15T10:02:00.000Z": the date is its first 10 characters, the time to the minute characters 11 to 16.
const DATE_END = 10;
const TIME_START = 11;
const TIME_END = 16;

/** Who saved the backup and what changed, for its header and its revision's reason. */
export interface BackupHeader {
    readonly savedAt: Date;
    /** "u/name", or "Sticky Manager" for the app's own changes. */
    readonly by: string;
    readonly what: string;
}

// The backup page's field order, which the README's reference follows.
const FIELD_ORDER = [
    "name",
    "enabled",
    "ended",
    "sunset",
    "title",
    "frequency",
    "monthly",
    "postTime",
    "ageLimit",
    "sticky",
    "slot",
    "maxComments",
    "lockOnRefresh",
    "endNote",
    "finalNote",
    "body",
] as const satisfies readonly (keyof ThreadConfig)[];

function cut(text: string, length: number): string {
    return text.length > length ? `${text.slice(0, length - ELLIPSIS.length)}${ELLIPSIS}` : text;
}

/** Text safe on one comment line: control and format characters (a newline in a thread name, say) become spaces. */
function oneLine(text: string): string {
    return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gv, " ");
}

/** `at` to the minute in UTC, as the backup page and its alerts give times: "2026-11-15 10:02 UTC". */
export function formatSavedAt(at: Date): string {
    const iso = at.toISOString();
    return `${iso.slice(0, DATE_END)} ${iso.slice(TIME_START, TIME_END)} UTC`;
}

function headerLines(header: BackupHeader): readonly string[] {
    const saved = `${formatSavedAt(header.savedAt)} by ${oneLine(header.by)}: ${cut(oneLine(header.what), MAX_WHAT_LENGTH)}`;
    return [
        BACKUP_SIGNATURE,
        `# Saved ${saved}.`,
        "# Sticky Manager rewrites this page after every change, so edits here are lost.",
        "# Change threads in the subreddit's mod menu: Sticky Manager threads.",
        "# To restore this revision or an earlier one, use Import there.",
    ];
}

/** One thread config as a YAML document, ending in a newline: fields in the config page's order, unset ones left out. */
function writeDocument(config: ThreadConfig): string {
    const ordered = Object.fromEntries(
        FIELD_ORDER.flatMap((field): [string, unknown][] => {
            const value = config[field];
            return value === undefined || value === null ? [] : [[field, value]];
        }),
    );
    return `---\n${stringify(ordered, { lineWidth: 0, blockQuote: "literal" })}`;
}

/** The thread configs' documents alone, as the backup page holds them: what the size check measures. */
export function backupDocumentsLength(configs: readonly ThreadConfig[]): number {
    return configs.reduce((length: number, config: ThreadConfig): number => length + writeDocument(config).length, 0);
}

/**
 * The backup page: the header, every thread config (paused ones included), then a closing comment line. The wiki
 * strips a page's final newline, which would take a blank line from a last body that ends in blank lines; the closing
 * line keeps every body whole.
 */
export function writeBackupPage(configs: readonly ThreadConfig[], header: BackupHeader): string {
    return `${headerLines(header).join("\n")}\n${configs.map(writeDocument).join("")}${CLOSING_LINE}\n`;
}

/** The backup revision's reason: "2026-11-15 10:02 UTC, u/x: changed regular-mt (title, body)", at most 250 characters. */
export function backupReason(header: BackupHeader): string {
    return cut(`${formatSavedAt(header.savedAt)}, ${oneLine(header.by)}: ${oneLine(header.what)}`, MAX_REASON_LENGTH);
}
