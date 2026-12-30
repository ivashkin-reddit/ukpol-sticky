import { getPin, lifecycleOf, MAX_SLOT } from "./threadConfig.js";
import type { ThreadConfig } from "./threadConfig.js";
import { firstThreadProblem } from "./threadConfigChecks.js";
import type { ConfigProblem, SchemaCheck } from "./threadConfigChecks.js";

// The problems of the stored thread configs as a whole list, with every thread counted, running or paused: a paused
// thread keeps its live post, so its slot still counts. And which of them a change may not bring in.

/** The most thread configs that may run at once. */
export const MAX_RUNNING = 10;

/** Why a change to the thread configs cannot be saved as it is, or what the list it saves still lacks. */
export type ListProblem =
    | Readonly<{ kind: "pendingWrite"; configName: string }>
    | Readonly<{ kind: "backupTooLarge"; length: number }>
    | Readonly<{ kind: "config"; problem: ConfigProblem }>
    | Readonly<{ kind: "deleted"; configName: string }>
    | Readonly<{ kind: "nameTaken"; configName: string }>
    | Readonly<{ kind: "sharedSlot"; slot: number; configNames: readonly string[] }>
    | Readonly<{ kind: "tooManyPinned"; count: number }>
    | Readonly<{ kind: "tooManyRunning"; count: number }>;

/** Each slot more than one thread asks for, with the threads that ask, by name in list order. */
function sharedSlots(configs: readonly ThreadConfig[]): readonly ListProblem[] {
    const holders = configs.flatMap((config: ThreadConfig): (readonly [number, string])[] =>
        config.slot == null ? [] : [[config.slot, config.name]],
    );
    const bySlot = Map.groupBy(holders, ([slot]: readonly [number, string]): number => slot);
    return [...bySlot]
        .filter(([, asking]: readonly [number, readonly (readonly [number, string])[]]): boolean => asking.length > 1)
        .map(([slot, asking]: readonly [number, readonly (readonly [number, string])[]]): ListProblem => ({
            kind: "sharedSlot",
            slot,
            configNames: asking.map(([, configName]: readonly [number, string]): string => configName),
        }));
}

/** The problems of the list as a whole: shared slots, too many pinned or running, a backup too large to write. */
export function assessList(
    configs: readonly ThreadConfig[],
    budget: Readonly<{ length: number; maximum: number }>,
): readonly ListProblem[] {
    const pinned = configs.filter((config: ThreadConfig): boolean => getPin(config).kind !== "none").length;
    const running = configs.filter((config: ThreadConfig): boolean => lifecycleOf(config) === "running").length;
    const { length, maximum } = budget;
    const limits: readonly (readonly [boolean, ListProblem])[] = [
        [pinned > MAX_SLOT, { kind: "tooManyPinned", count: pinned }],
        [running > MAX_RUNNING, { kind: "tooManyRunning", count: running }],
        [length > maximum, { kind: "backupTooLarge", length }],
    ];
    return [
        ...sharedSlots(configs),
        ...limits
            .filter(([over]: readonly [boolean, ListProblem]): boolean => over)
            .map(([, problem]: readonly [boolean, ListProblem]): ListProblem => problem),
    ];
}

/** What makes two list problems the same problem: their kind, and for a shared slot, the slot and who shares it. */
function problemKey(problem: ListProblem): string {
    return problem.kind === "sharedSlot"
        ? `sharedSlot:${String(problem.slot)}:${problem.configNames.join("\n")}`
        : problem.kind;
}

/** How bad a list problem is, for telling whether a change made it worse: a count, a length, or none. */
function severity(problem: ListProblem): number {
    switch (problem.kind) {
        case "tooManyPinned":
        case "tooManyRunning":
            return problem.count;
        case "backupTooLarge":
            return problem.length;
        case "config":
        case "deleted":
        case "pendingWrite":
        case "nameTaken":
        case "sharedSlot":
            return 0;
    }
}

/**
 * The problems of the list after a change that the change may not bring: one it brought in, one it made worse, and a
 * shared slot naming a thread it adds or resumes. The others the list already had, as the upgrade can leave it, so
 * they are warnings: a moderator can still save an unrelated change, or one that fixes them.
 */
export function blockingProblems(
    after: readonly ListProblem[],
    before: readonly ListProblem[],
    startsRunning: readonly string[],
): readonly ListProblem[] {
    return after.filter((problem: ListProblem): boolean => {
        const old = before.find((candidate: ListProblem): boolean => problemKey(candidate) === problemKey(problem));
        if (old === undefined || severity(problem) > severity(old)) {
            return true;
        }

        return (
            problem.kind === "sharedSlot" &&
            problem.configNames.some((configName: string): boolean => startsRunning.includes(configName))
        );
    });
}

/** Facts about the stored representation needed to evaluate a proposed list. */
export interface FormatChecks {
    readonly schema: (values: readonly ThreadConfig[]) => SchemaCheck;
    readonly problems: (configs: readonly ThreadConfig[]) => readonly ListProblem[];
}

/**
 * The problems of the threads a change wrote, each on its own: today's per-thread checks, then the schema, which
 * catches a value no form offers.
 */
export function threadProblems(
    configs: readonly ThreadConfig[],
    written: readonly string[],
    format: FormatChecks,
): readonly ListProblem[] {
    return configs
        .filter((config: ThreadConfig): boolean => written.includes(config.name))
        .flatMap((config: ThreadConfig): ListProblem[] => {
            const problem = firstThreadProblem(config);
            if (problem !== undefined) {
                return [{ kind: "config", problem }];
            }

            const schema = format.schema([config]);
            return schema.kind === "invalid"
                ? [{ kind: "config", problem: { kind: "invalidSchema", errors: schema.errors } }]
                : [];
        });
}
