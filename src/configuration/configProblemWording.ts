import json2md from "json2md";
import type { ModeratorAlert } from "../notifications/index.js";
import { MAX_BACKUP_LENGTH } from "./domain/backupFormat.js";
import { MAX_RUNNING } from "./domain/listProblems.js";
import type { ListProblem } from "./domain/listProblems.js";
import { CONFIG_PAGE, MAX_SLOT } from "./domain/threadConfig.js";
import type { ConfigProblem, ThreadField } from "./domain/threadConfigChecks.js";
import type { ConfigPageProblem } from "./domain/threadConfigsText.js";

// A config problem in the places it is worded: the moderator alert to whoever saved the config page, the developer
// log, the status, and the threads forms. Kept together, so they cannot drift apart.

const KEEPING_EXISTING_CONFIG = "The existing config will be used until the issue is resolved.";

type MarkdownBlock = Readonly<{ blockquote: string }> | Readonly<{ p: string }>;

function alert(subject: string, body: readonly MarkdownBlock[]): ModeratorAlert {
    return { subject, bodyMarkdown: json2md([...body]) };
}

function trimmed(errors: readonly string[]): string[] {
    return errors.map((error: string): string => error.trim());
}

type PinProblem = Extract<ConfigPageProblem, Readonly<{ kind: "sharedSlot" | "tooManyPinned" }>>;

/** The alert for a problem with the thread configs' pins. */
function describePinProblem(problem: PinProblem, addressee: string): ModeratorAlert {
    if (problem.kind === "sharedSlot") {
        return alert(`Two configs share slot ${String(problem.slot)}`, [
            {
                p: `${addressee}, configs ${problem.configNames[0]} and ${problem.configNames[1]} both ask for slot ${String(problem.slot)} in wiki page ${CONFIG_PAGE}. Give each pinned config its own slot.`,
            },
            { p: KEEPING_EXISTING_CONFIG },
        ]);
    }

    return alert(`Too many pinned configs in wiki page ${CONFIG_PAGE}`, [
        {
            p: `${addressee}, ${String(problem.count)} enabled configs in wiki page ${CONFIG_PAGE} are pinned (with slot or sticky: true), but Reddit holds at most ${String(MAX_SLOT)} highlights. Unpin some, then save the page again.`,
        },
        { p: KEEPING_EXISTING_CONFIG },
    ]);
}

/** The alert for a config problem, addressed to the moderator who saved the config page. */
export function describeProblem(problem: ConfigPageProblem, addressee: string): ModeratorAlert {
    switch (problem.kind) {
        case "invalidYaml":
            return alert(`Invalid YAML in wiki page ${CONFIG_PAGE}`, [
                { p: `${addressee}, the wiki page ${CONFIG_PAGE} contains invalid YAML. Please fix it.` },
                { p: "Errors:" },
                { blockquote: problem.errors.join("\n") },
                { p: KEEPING_EXISTING_CONFIG },
            ]);
        case "invalidSchema":
            return alert(`Invalid config in wiki page ${CONFIG_PAGE}`, [
                { p: `${addressee}, the config in wiki page ${CONFIG_PAGE} is invalid. Please fix it.` },
                { p: "Errors:" },
                { blockquote: problem.errors },
                { p: KEEPING_EXISTING_CONFIG },
            ]);
        case "incompleteSchedule":
            return alert(`Incomplete schedule in config ${problem.configName}`, [
                {
                    p: `${addressee}, config ${problem.configName} must define both frequency and postTime, or omit both to refresh only when maxComments is reached.`,
                },
            ]);
        case "invalidDateFormat":
            return alert(`Invalid date format in config ${problem.configName}`, [
                { p: `${addressee}, the date format in config ${problem.configName} is invalid. Please fix it.` },
                { p: `The date format \`${problem.dateFormat}\` is not a valid format string.` },
            ]);
        case "duplicateNames":
            return alert(`Duplicate config names in wiki page ${CONFIG_PAGE}`, [
                {
                    p: `${addressee}, there are duplicate config names in wiki page ${CONFIG_PAGE}. Please ensure all config names are unique.`,
                },
            ]);
        case "invalidValue":
            return alert(`Invalid config in wiki page ${CONFIG_PAGE}`, [
                { p: `${addressee}, config "${problem.configName}" is invalid: ${problem.reason}. Please fix it.` },
                { p: KEEPING_EXISTING_CONFIG },
            ]);
        case "sharedSlot":
        case "tooManyPinned":
            return describePinProblem(problem, addressee);
    }
}

/** A config problem in one line, for the app's logs. */
export function summarizeProblem(problem: ConfigPageProblem): string {
    switch (problem.kind) {
        case "invalidYaml":
            return `invalid YAML: ${trimmed(problem.errors).join(" | ")}`;
        case "invalidSchema":
            return `invalid config: ${problem.errors}`;
        case "incompleteSchedule":
            return `thread config ${problem.configName} sets only one of frequency and postTime`;
        case "invalidDateFormat":
            return `thread config ${problem.configName} has an invalid date format (${problem.dateFormat}): ${problem.cause.message}`;
        case "duplicateNames":
            return "two thread configs share a name";
        case "invalidValue":
            return `thread config "${problem.configName}" is invalid: ${problem.reason}`;
        case "sharedSlot":
            return `thread configs ${problem.configNames[0]} and ${problem.configNames[1]} share slot ${String(problem.slot)}`;
        case "tooManyPinned":
            return `${String(problem.count)} enabled thread configs are pinned; at most ${String(MAX_SLOT)} can be`;
    }
}

/** A config problem in one paragraph, for the status. */
export function describeProblemForStatus(problem: ConfigPageProblem): string {
    switch (problem.kind) {
        case "invalidYaml":
            return `The page contains invalid YAML: ${trimmed(problem.errors).join(" ")}`;
        case "invalidSchema":
            return `The config is invalid: ${problem.errors}.`;
        case "incompleteSchedule":
            return `Config ${problem.configName} must define both frequency and postTime, or omit both to refresh only when maxComments is reached.`;
        case "invalidDateFormat":
            return `The date format \`${problem.dateFormat}\` in config ${problem.configName} is not a valid format string.`;
        case "duplicateNames":
            return "Two configs share a name; every config name must be unique.";
        case "invalidValue":
            return `Config "${problem.configName}" is invalid: ${problem.reason}.`;
        case "sharedSlot":
            return `Configs ${problem.configNames[0]} and ${problem.configNames[1]} both ask for slot ${String(problem.slot)}; each pinned config needs its own slot.`;
        case "tooManyPinned":
            return `${String(problem.count)} enabled configs are pinned, but Reddit holds at most ${String(MAX_SLOT)} highlights.`;
    }
}

/** Two names are a pair: "both" ask, where more "all" ask. */
const PAIR = 2;

/** Names as a sentence lists them: "a", "a and b", "a, b and c". */
function listNames(names: readonly string[]): string {
    return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}` : names.join("");
}

function describeSharedSlot(slot: number, configNames: readonly string[]): string {
    const asking = configNames.length > PAIR ? "all ask" : "both ask";
    return `${listNames(configNames)} ${asking} for slot ${String(slot)}; each pinned thread needs its own slot.`;
}

function describeTooManyPinned(count: number): string {
    return `${String(count)} threads are pinned, but Reddit holds at most ${String(MAX_SLOT)} highlights.`;
}

/** A config problem in one sentence, for a form's help text or the status: no mention of the wiki. */
function describeProblemForForm(problem: ConfigProblem): string {
    switch (problem.kind) {
        case "invalidSchema":
            return `The thread configs are invalid: ${problem.errors}.`;
        case "incompleteSchedule":
            return "Set both a frequency and a post time, or choose Only at the comment cap.";
        case "invalidDateFormat":
            return `The date format \`${problem.dateFormat}\` in the title is not a valid format string.`;
        case "duplicateNames":
            return "Two threads share a name; every name must be unique.";
        case "invalidValue":
            return `${problem.configName}: ${problem.reason}.`;
        case "sharedSlot":
            return describeSharedSlot(problem.slot, problem.configNames);
        case "tooManyPinned":
            return describeTooManyPinned(problem.count);
    }
}

/** A problem with a change to the thread configs, in one or two sentences, for the forms and the status. */
export function describeListProblem(problem: ListProblem): string {
    switch (problem.kind) {
        case "config":
            return describeProblemForForm(problem.problem);
        case "tooManyRunning":
            return `${String(problem.count)} managed threads would run. At most ${String(MAX_RUNNING)} managed threads can run at once.`;
        case "sharedSlot":
            return describeSharedSlot(problem.slot, problem.configNames);
        case "tooManyPinned":
            return describeTooManyPinned(problem.count);
        case "backupTooLarge":
            return `Together the thread configs would fill ${problem.length.toLocaleString("en")} of the backup's ${MAX_BACKUP_LENGTH.toLocaleString("en")} characters. Shorten a body or end note, or delete a paused thread.`;
        case "nameTaken":
            return `A thread named ${problem.configName} already exists.`;
        case "deleted":
            return `${problem.configName} was deleted.`;
    }
}

/** The form field a config problem belongs beside; undefined for one that belongs at the top of the form. */
function configProblemField(problem: ConfigProblem): ThreadField | undefined {
    switch (problem.kind) {
        case "invalidValue":
            return problem.field;
        case "incompleteSchedule":
            return "postTime";
        case "invalidDateFormat":
            return "title";
        case "sharedSlot":
        case "tooManyPinned":
            return "pin";
        case "duplicateNames":
        case "invalidSchema":
            return undefined;
    }
}

/** The form field a problem belongs beside; undefined for one that belongs at the top of the form. */
export function problemField(problem: ListProblem): ThreadField | "then" | undefined {
    switch (problem.kind) {
        case "config":
            return configProblemField(problem.problem);
        case "sharedSlot":
        case "tooManyPinned":
            return "pin";
        case "tooManyRunning":
            return "then";
        case "backupTooLarge":
            return "body";
        case "nameTaken":
            return "name";
        case "deleted":
            return undefined;
    }
}
