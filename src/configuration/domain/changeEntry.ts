import { isEqual, uniq } from "lodash";
import type {
    ThreadEntry,
    EndingReason,
    FieldChange,
    ReplaceEntry,
    ReplaceSource,
    ThreadAction,
} from "../../changes/index.js";
import type { ThreadConfig } from "./threadConfig.js";

export type ConfigSaveEntry = ThreadEntry | ReplaceEntry;

// What a planned change to the thread configs did, for its change history entry, and what must follow it.

/** The most of a setting's value an entry keeps; texts are kept as their lengths. */
const SHORT_VALUE = 80;
// A thread's settings and texts, in the backup page's order; enabled and the lifecycle marks are told by the entry's
// action instead.
const COMPARED_FIELDS = [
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
// What an import summary and the backup's lists compare besides: the lifecycle marks a thread entry tells by its action.
const LISTED_FIELDS = [...COMPARED_FIELDS, "sunset", "ended"] as const satisfies readonly (keyof ThreadConfig)[];
const TEXT_FIELDS: readonly (keyof ThreadConfig)[] = ["body", "endNote", "finalNote"];

/** What a change's entry is about: one thread, or the whole list replaced from a source. */
export type EntrySubject =
    | Readonly<{ kind: "replace"; source: ReplaceSource; revisionId: string | undefined }>
    | Readonly<{ kind: "thread"; configName: string; endedBecause: EndingReason | undefined }>;

/** When the change was made, and by which moderator. */
export interface PlanContext {
    /** An explicit Start fresh creates an empty list where no list existed. */
    readonly initialiseEmpty?: boolean;
    readonly at: Date;
    /** Undefined for the app's own changes: a restore, or the config page's last revision at the upgrade. */
    readonly moderator: string | undefined;
}

/** What must follow a change once it is stored. */
export interface ChangeEffects {
    /** Running threads added, changed or resumed, and threads ended: each needs a refresh. */
    readonly refresh: readonly string[];
    /** Threads paused by the change: their pending refreshes stop. */
    readonly stop: readonly string[];
    /** Threads deleted: everything recorded for them is forgotten. */
    readonly forget: readonly string[];
}

/** Which threads a replacement added, changed, deleted, paused and resumed, by name. */
export type ListDiff = Pick<ReplaceEntry, "added" | "changed" | "deleted" | "paused" | "resumed">;

/** The list before and after a change. */
export interface ListChange {
    readonly before: readonly ThreadConfig[];
    readonly after: readonly ThreadConfig[];
}

/** A setting's value as an entry keeps it: texts as their lengths, others cut to 80 characters; undefined when unset. */
function shortValue(field: keyof ThreadConfig, config: ThreadConfig | undefined): string | undefined {
    const value = config?.[field];
    if (value === undefined || value === null) {
        return undefined;
    }

    const text = String(value);
    if (TEXT_FIELDS.includes(field)) {
        return `${text.length.toLocaleString("en")} characters`;
    }

    return text.length > SHORT_VALUE ? `${text.slice(0, SHORT_VALUE - 1)}…` : text;
}

/**
 * The `fields` that differ between two versions of a thread, the settings and texts unless given; an unset value and a
 * null one are the same.
 */
function fieldChanges(
    before: ThreadConfig | undefined,
    after: ThreadConfig | undefined,
    fields: readonly (keyof ThreadConfig)[] = COMPARED_FIELDS,
): readonly FieldChange[] {
    return fields.flatMap((field: keyof ThreadConfig): FieldChange[] =>
        isEqual(before?.[field] ?? undefined, after?.[field] ?? undefined)
            ? []
            : [{ field, before: shortValue(field, before), after: shortValue(field, after) }],
    );
}

/** The lifecycle change between two versions of a thread, if any: an ending, a start again, or a sunset set or cancelled. */
function lifecycleAction(before: ThreadConfig, after: ThreadConfig): ThreadAction | undefined {
    if (before.ended !== true && after.ended === true) {
        return "ended";
    }

    if (before.ended === true && after.ended !== true) {
        return "startedAgain";
    }

    if (before.sunset !== true && after.sunset === true) {
        return "sunsetSet";
    }

    return before.sunset === true && after.sunset !== true ? "sunsetCancelled" : undefined;
}

function threadAction(before: ThreadConfig | undefined, after: ThreadConfig | undefined): ThreadAction {
    if (before === undefined) {
        return "added";
    }

    if (after === undefined) {
        return "deleted";
    }

    const lifecycle = lifecycleAction(before, after);
    if (lifecycle !== undefined) {
        return lifecycle;
    }

    if (before.enabled === after.enabled) {
        return "changed";
    }

    return after.enabled ? "resumed" : "paused";
}

function namesOf(configs: readonly ThreadConfig[]): string[] {
    return configs.map((config: ThreadConfig): string => config.name);
}

/** A thread a replacement keeps but changes, and the settings and texts it changes. */
export interface ChangedThread {
    /** Import needs the previous lifecycle to distinguish starting again from resuming. */
    readonly restart?: true;
    readonly configName: string;
    readonly fields: readonly string[];
}

/** The threads in both lists whose settings or texts differ, in the later list's order, each with its fields. */
export function changedThreads(before: readonly ThreadConfig[], after: readonly ThreadConfig[]): ChangedThread[] {
    const old = new Map(before.map((config: ThreadConfig): [string, ThreadConfig] => [config.name, config]));
    return after.flatMap((config: ThreadConfig): ChangedThread[] => {
        const previous = old.get(config.name);
        const fields = previous === undefined ? [] : fieldChanges(previous, config, LISTED_FIELDS);
        return fields.length === 0
            ? []
            : [
                  {
                      configName: config.name,
                      ...(previous?.ended === true && config.enabled ? { restart: true } : {}),
                      fields: fields.map((change: FieldChange): string => change.field),
                  },
              ];
    });
}

/**
 * Which threads a replacement added, changed, deleted, paused and resumed, by name. A thread it ended is changed, not
 * paused: its refresh ends its live post.
 */
export function diffLists(before: readonly ThreadConfig[], after: readonly ThreadConfig[]): ListDiff {
    const old = new Map(before.map((config: ThreadConfig): [string, ThreadConfig] => [config.name, config]));
    const next = new Set(namesOf(after));
    const kept = after.filter((config: ThreadConfig): boolean => old.has(config.name));
    const wasRunning = (config: ThreadConfig): boolean | undefined => old.get(config.name)?.enabled;
    return {
        added: namesOf(after.filter((config: ThreadConfig): boolean => !old.has(config.name))),
        changed: changedThreads(before, after).map((thread: ChangedThread): string => thread.configName),
        deleted: namesOf(before.filter((config: ThreadConfig): boolean => !next.has(config.name))),
        paused: namesOf(
            kept.filter(
                (config: ThreadConfig): boolean =>
                    wasRunning(config) === true && !config.enabled && config.ended !== true,
            ),
        ),
        resumed: namesOf(
            kept.filter((config: ThreadConfig): boolean => wasRunning(config) === false && config.enabled),
        ),
    };
}

/** The change history entry for a change: the thread's action and the fields it changed, or the replacement's groups. */
export function describeEntry(subject: EntrySubject, lists: ListChange, context: PlanContext): ConfigSaveEntry {
    if (subject.kind === "replace") {
        return {
            kind: "replace",
            at: context.at,
            moderator: context.moderator,
            source: subject.source,
            revisionId: subject.revisionId,
            ...diffLists(lists.before, lists.after),
        };
    }

    const before = lists.before.find((config: ThreadConfig): boolean => config.name === subject.configName);
    const after = lists.after.find((config: ThreadConfig): boolean => config.name === subject.configName);
    return {
        kind: "thread",
        at: context.at,
        moderator: context.moderator,
        action: threadAction(before, after),
        configName: subject.configName,
        fields: fieldChanges(before, after),
        ...(subject.endedBecause === undefined ? {} : { endedBecause: subject.endedBecause }),
    };
}

/** The threads `lists.after` holds ended that `lists.before` did not. */
function newlyEnded(lists: ListChange): string[] {
    const wasEnded = new Set(namesOf(lists.before.filter((config: ThreadConfig): boolean => config.ended === true)));
    return namesOf(
        lists.after.filter((config: ThreadConfig): boolean => config.ended === true && !wasEnded.has(config.name)),
    );
}

/**
 * What must follow a change: refreshes for running threads it added, changed or resumed, and for those it ended (the
 * refresh ends the live post); stopped refreshes for those it paused; and what it deleted forgotten.
 */
export function describeEffects(lists: ListChange): ChangeEffects {
    const diff = diffLists(lists.before, lists.after);
    const running = new Set(namesOf(lists.after.filter((config: ThreadConfig): boolean => config.enabled)));
    const runningChanged = uniq([...diff.added, ...diff.changed, ...diff.resumed]).filter(
        (configName: string): boolean => running.has(configName),
    );
    return { refresh: uniq([...runningChanged, ...newlyEnded(lists)]), stop: diff.paused, forget: diff.deleted };
}
