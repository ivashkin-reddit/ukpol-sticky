import { vi } from "vitest";
import type { Mock } from "vitest";
import { getPin } from "../../src/configuration/index.js";
import type { Pin, ThreadConfig } from "../../src/configuration/index.js";
import type { AppliedThreadConfigs, RefreshCheckRuns } from "../../src/rotation/index.js";

// Rotation's records that the fakes keep in memory, so what a use case records reads back as it.

export type FakeAppliedThreadConfigs = Readonly<{
    matches: Mock<AppliedThreadConfigs["matches"]>;
    record: Mock<AppliedThreadConfigs["record"]>;
    readPinPlaced: Mock<AppliedThreadConfigs["readPinPlaced"]>;
    recordPinPlaced: Mock<AppliedThreadConfigs["recordPinPlaced"]>;
    configNames: Mock<AppliedThreadConfigs["configNames"]>;
    forget: Mock<AppliedThreadConfigs["forget"]>;
}>;

export type FakeRefreshCheckRuns = Readonly<{
    complete: Mock<RefreshCheckRuns["complete"]>;
    lastCompleted: Mock<RefreshCheckRuns["lastCompleted"]>;
    record: Mock<RefreshCheckRuns["record"]>;
    list: Mock<RefreshCheckRuns["list"]>;
}>;

/**
 * The pins placed, behaving like the stored ones: each reads back as last recorded, else as its applied version's pin.
 * Each of `initial` starts with its pin placed, as after its refresh succeeded.
 */
function fakePinsPlaced(
    initial: readonly ThreadConfig[],
    appliedOf: (configName: string) => ThreadConfig | undefined,
): Pick<FakeAppliedThreadConfigs, "readPinPlaced" | "recordPinPlaced"> & Readonly<{ placed: Map<string, Pin> }> {
    const placed = new Map(initial.map((config): readonly [string, Pin] => [config.name, getPin(config)]));
    return {
        placed,
        readPinPlaced: vi
            .fn<AppliedThreadConfigs["readPinPlaced"]>()
            .mockImplementation(async (configName: string): Promise<Pin | undefined> => {
                const appliedConfig = appliedOf(configName);
                return await Promise.resolve(
                    placed.get(configName) ?? (appliedConfig === undefined ? undefined : getPin(appliedConfig)),
                );
            }),
        recordPinPlaced: vi
            .fn<AppliedThreadConfigs["recordPinPlaced"]>()
            .mockImplementation(async (configName: string, pin: Pin): Promise<void> => {
                placed.set(configName, pin);
                await Promise.resolve();
            }),
    };
}

/**
 * Applied thread configs that behave like the stored ones: a thread config matches the version last recorded under its
 * name, compared as JSON, and reads back as it. Each of `configs` that is enabled starts applied, as after its refresh.
 */
export function createFakeAppliedThreadConfigs(configs: readonly ThreadConfig[]): FakeAppliedThreadConfigs {
    const applied = new Map(
        configs
            .filter((config): boolean => config.enabled)
            .map((config): readonly [string, ThreadConfig] => [config.name, config]),
    );
    const { placed, readPinPlaced, recordPinPlaced } = fakePinsPlaced(
        [...applied.values()],
        (configName: string): ThreadConfig | undefined => applied.get(configName),
    );
    return {
        matches: vi
            .fn<AppliedThreadConfigs["matches"]>()
            .mockImplementation(
                async (config: ThreadConfig): Promise<boolean> =>
                    await Promise.resolve(JSON.stringify(applied.get(config.name)) === JSON.stringify(config)),
            ),
        record: vi
            .fn<AppliedThreadConfigs["record"]>()
            .mockImplementation(async (config: ThreadConfig): Promise<void> => {
                const replaced = applied.get(config.name);
                if (replaced !== undefined && !placed.has(config.name)) {
                    placed.set(config.name, getPin(replaced));
                }

                applied.set(config.name, config);
                await Promise.resolve();
            }),
        readPinPlaced,
        recordPinPlaced,
        configNames: vi
            .fn<AppliedThreadConfigs["configNames"]>()
            .mockImplementation(async (): Promise<readonly string[]> => await Promise.resolve([...applied.keys()])),
        forget: vi
            .fn<AppliedThreadConfigs["forget"]>()
            .mockImplementation(async (configNames: readonly string[]): Promise<void> => {
                for (const configName of configNames) {
                    applied.delete(configName);
                    placed.delete(configName);
                }

                await Promise.resolve();
            }),
    };
}

/** The refresh check's record of its runs, behaving like the stored one: `runs` recorded so far, oldest first. */
export function createFakeRefreshCheckRuns(runs: readonly Date[]): FakeRefreshCheckRuns {
    let recorded = [...runs];
    return {
        complete: vi.fn<RefreshCheckRuns["complete"]>().mockResolvedValue(undefined),
        lastCompleted: vi.fn<RefreshCheckRuns["lastCompleted"]>().mockResolvedValue(undefined),
        record: vi
            .fn<RefreshCheckRuns["record"]>()
            .mockImplementation(async (at: Date, keepSince: Date): Promise<void> => {
                recorded = [...recorded, at]
                    .filter((run: Date): boolean => run.getTime() >= keepSince.getTime())
                    .sort((first: Date, second: Date): number => first.getTime() - second.getTime());
                await Promise.resolve();
            }),
        list: vi
            .fn<RefreshCheckRuns["list"]>()
            .mockImplementation(async (): Promise<readonly Date[]> => await Promise.resolve(recorded)),
    };
}
