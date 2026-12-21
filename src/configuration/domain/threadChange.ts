import { isEqual } from "lodash";
import type { Change, EndingReason, ReplaceSource } from "../../changes/index.js";
import { describeEffects, describeEntry } from "./changeEntry.js";
import type { ChangeEffects, EntrySubject, ListChange, PlanContext } from "./changeEntry.js";
import { blockingProblems, listProblems } from "./listProblems.js";
import type { ListProblem } from "./listProblems.js";
import { checkThreadConfigSchema, lifecycleOf } from "./threadConfig.js";
import type { ThreadConfig } from "./threadConfig.js";
import { checkThreadConfigs, firstThreadProblem } from "./threadConfigChecks.js";
import { withoutUnset } from "./withoutUnset.js";

// One change to the stored thread configs, planned: applied to the list, checked, and described for the change history
// and for what must follow it. Pure: the change path (changePath.ts) reads, commits and follows up.

/** The thread form saves settings and lifecycle marks. The text form saves the texts separately. */
export type ThreadSettings = Pick<
    ThreadConfig,
    | "ageLimit"
    | "enabled"
    | "ended"
    | "frequency"
    | "monthly"
    | "lockOnRefresh"
    | "maxComments"
    | "postTime"
    | "slot"
    | "sticky"
    | "sunset"
    | "title"
>;

/** A thread's texts: its live posts' body, the end note left on a retired one, and the final note left when it ends. */
export type ThreadTexts = Pick<ThreadConfig, "body" | "endNote" | "finalNote">;

/** One change to the stored thread configs. */
export type ThreadChange =
    | Readonly<{ kind: "add"; config: ThreadConfig }>
    | Readonly<{ kind: "delete"; configName: string }>
    | Readonly<{ kind: "edit"; configName: string; settings: ThreadSettings }>
    | Readonly<{ kind: "editText"; configName: string; texts: ThreadTexts }>
    /** End now or the refresh that found the thread due then ends its live post under the thread's lock. */
    | Readonly<{
          kind: "end";
          configName: string;
          /** The final note to save with the ending; empty for none. */
          finalNote: string;
          /** Why Sticky Manager ended it on its own; undefined for a moderator's End now. */
          endedBecause: EndingReason | undefined;
      }>
    | Readonly<{
          kind: "replace";
          configs: readonly ThreadConfig[];
          source: ReplaceSource;
          revisionId: string | undefined;
      }>;

/** A planned change: the list to store, its entry and what follows it; or why it is refused; or that it changes nothing. */
export type ChangePlan =
    | Readonly<{
          kind: "planned";
          configs: readonly ThreadConfig[];
          entry: Change;
          effects: ChangeEffects;
          /** Problems the stored list keeps, which the change neither brought nor worsened. */
          warnings: readonly ListProblem[];
      }>
    | Readonly<{ kind: "refused"; problems: readonly ListProblem[] }>
    | Readonly<{ kind: "unchanged" }>;

/** The list a change makes, the threads it wrote, and those it starts running; or why it cannot apply at all. */
type Applied =
    | Readonly<{
          kind: "applied";
          configs: readonly ThreadConfig[];
          written: readonly string[];
          startsRunning: readonly string[];
      }>
    | Readonly<{ kind: "refused"; problem: ListProblem }>;

function named(configs: readonly ThreadConfig[], configName: string): ThreadConfig | undefined {
    return configs.find((config: ThreadConfig): boolean => config.name === configName);
}

function startsRunning(before: ThreadConfig | undefined, after: ThreadConfig): boolean {
    return lifecycleOf(after) === "running" && (before === undefined || lifecycleOf(before) !== "running");
}

/** Replaces one thread config with what `update` makes of it; refused when it was deleted. */
function applyToThread(
    configs: readonly ThreadConfig[],
    configName: string,
    update: (config: ThreadConfig) => ThreadConfig,
): Applied {
    const before = named(configs, configName);
    if (before === undefined) {
        return { kind: "refused", problem: { kind: "deleted", configName } };
    }

    const after = withoutUnset(update(before));
    return {
        kind: "applied",
        configs: configs.map((config: ThreadConfig): ThreadConfig => (config.name === configName ? after : config)),
        written: [configName],
        startsRunning: startsRunning(before, after) ? [configName] : [],
    };
}

/** Adds a thread; an add of one the list already holds exactly, as a repeated submission makes, changes nothing. */
function applyAdd(configs: readonly ThreadConfig[], added: ThreadConfig): Applied {
    const existing = named(configs, added.name);
    if (existing !== undefined) {
        return isEqual(existing, withoutUnset(added))
            ? { kind: "applied", configs, written: [], startsRunning: [] }
            : { kind: "refused", problem: { kind: "nameTaken", configName: added.name } };
    }

    return {
        kind: "applied",
        configs: [...configs, withoutUnset(added)],
        written: [added.name],
        startsRunning: lifecycleOf(added) === "running" ? [added.name] : [],
    };
}

function applyDelete(configs: readonly ThreadConfig[], configName: string): Applied {
    if (named(configs, configName) === undefined) {
        return { kind: "refused", problem: { kind: "deleted", configName } };
    }

    return {
        kind: "applied",
        configs: configs.filter((config: ThreadConfig): boolean => config.name !== configName),
        written: [],
        startsRunning: [],
    };
}

function applyReplace(configs: readonly ThreadConfig[], replacements: readonly ThreadConfig[]): Applied {
    const next = replacements.map(withoutUnset);
    return {
        kind: "applied",
        configs: next,
        written: next.map((config: ThreadConfig): string => config.name),
        startsRunning: next
            .filter((config: ThreadConfig): boolean => startsRunning(named(configs, config.name), config))
            .map((config: ThreadConfig): string => config.name),
    };
}

function markEnded(config: ThreadConfig, finalNote: string): ThreadConfig {
    return { ...config, enabled: false, ended: true, sunset: null, finalNote };
}

/** End it first keeps the stored note. An already ended thread is unchanged, so its stored form stays intact. */
export function versionAfterEnd(config: ThreadConfig): ThreadConfig {
    return lifecycleOf(config) === "ended" ? config : withoutUnset(markEnded(config, config.finalNote ?? ""));
}

function apply(configs: readonly ThreadConfig[], change: ThreadChange): Applied {
    switch (change.kind) {
        case "edit":
            return applyToThread(configs, change.configName, (config: ThreadConfig): ThreadConfig => ({
                name: config.name,
                body: config.body,
                ...(config.endNote == null ? {} : { endNote: config.endNote }),
                ...(config.finalNote == null ? {} : { finalNote: config.finalNote }),
                ...change.settings,
            }));
        case "editText":
            return applyToThread(configs, change.configName, (config: ThreadConfig): ThreadConfig => ({
                ...config,
                body: change.texts.body,
                endNote: change.texts.endNote ?? null,
                finalNote: change.texts.finalNote ?? null,
            }));
        case "end":
            return applyToThread(configs, change.configName, (config: ThreadConfig): ThreadConfig =>
                markEnded(config, change.finalNote),
            );
        case "add":
            return applyAdd(configs, change.config);
        case "delete":
            return applyDelete(configs, change.configName);
        case "replace":
            return applyReplace(configs, change.configs);
    }
}

/**
 * The problems of the threads a change wrote, each on its own: today's per-thread checks, then the schema, which
 * catches a value no form offers.
 */
function threadProblems(configs: readonly ThreadConfig[], written: readonly string[]): readonly ListProblem[] {
    return configs
        .filter((config: ThreadConfig): boolean => written.includes(config.name))
        .flatMap((config: ThreadConfig): ListProblem[] => {
            const problem = firstThreadProblem(config);
            if (problem !== undefined) {
                return [{ kind: "config", problem }];
            }

            const schema = checkThreadConfigSchema([config]);
            return schema.kind === "invalid"
                ? [{ kind: "config", problem: { kind: "invalidSchema", errors: schema.errors } }]
                : [];
        });
}

function duplicateNames(configs: readonly ThreadConfig[]): readonly ListProblem[] {
    const names = configs.map((config: ThreadConfig): string => config.name);
    return new Set(names).size === names.length ? [] : [{ kind: "config", problem: { kind: "duplicateNames" } }];
}

/**
 * The problems that refuse an applied change. A restore and the config page's last revision pass on today's checks
 * alone, and an import must have no problem at all; a form's change is refused for problems in the threads it wrote,
 * and for list problems it brought in, made worse, or that name a thread it starts running.
 */
function refusingProblems(
    change: ThreadChange,
    current: readonly ThreadConfig[],
    applied: Extract<Applied, Readonly<{ kind: "applied" }>>,
): readonly ListProblem[] {
    if (change.kind === "replace" && change.source !== "import") {
        const check = checkThreadConfigs(applied.configs);
        return check.kind === "invalid" ? [{ kind: "config", problem: check.problem }] : [];
    }

    const after = listProblems(applied.configs);
    const listed =
        change.kind === "replace"
            ? [...duplicateNames(applied.configs), ...after]
            : blockingProblems(after, listProblems(current), applied.startsRunning);
    return [...threadProblems(applied.configs, applied.written), ...listed];
}

function subjectOf(change: ThreadChange): EntrySubject {
    switch (change.kind) {
        case "replace":
            return { kind: "replace", source: change.source, revisionId: change.revisionId };
        case "add":
            return { kind: "thread", configName: change.config.name, endedBecause: undefined };
        case "end":
            return { kind: "thread", configName: change.configName, endedBecause: change.endedBecause };
        case "delete":
        case "edit":
        case "editText":
            return { kind: "thread", configName: change.configName, endedBecause: undefined };
    }
}

/**
 * What must follow the change. An end change's maker ends the live post itself, holding the thread's lock, so it asks
 * for no refresh of the thread: one requested would race that ending for the lock, and End now's request, losing,
 * would leave the ending to it.
 */
function effectsOf(change: ThreadChange, lists: ListChange): ChangeEffects {
    const effects = describeEffects(lists);
    return change.kind === "end"
        ? {
              ...effects,
              refresh: effects.refresh.filter((configName: string): boolean => configName !== change.configName),
          }
        : effects;
}

/** A change that passed its checks: the list to store, its entry, what follows it, and the warnings it keeps. */
function planned(change: ThreadChange, lists: ListChange, context: PlanContext): ChangePlan {
    return {
        kind: "planned",
        configs: lists.after,
        entry: describeEntry(subjectOf(change), lists, context),
        effects: effectsOf(change, lists),
        warnings: listProblems(lists.after),
    };
}

/**
 * Plans one change to the stored thread configs: the new list, its change history entry and what must follow it; or
 * the problems that refuse it; or that it changes nothing. Problems the list already had (from the upgrade) and that the
 * change did not worsen are warnings.
 */
export function planChange(stored: readonly ThreadConfig[], change: ThreadChange, context: PlanContext): ChangePlan {
    const current = stored.map(withoutUnset);
    const applied = apply(current, change);
    if (applied.kind === "refused") {
        return { kind: "refused", problems: [applied.problem] };
    }

    if (context.initialiseEmpty !== true && isEqual(applied.configs, current)) {
        return { kind: "unchanged" };
    }

    const problems = refusingProblems(change, current, applied);
    if (problems.length > 0) {
        return { kind: "refused", problems };
    }

    return planned(change, { before: current, after: applied.configs }, context);
}
