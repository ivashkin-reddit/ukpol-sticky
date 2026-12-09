import { vi } from "vitest";
import type { Mock } from "vitest";
import type { ThreadConfig } from "../../src/configuration/index.js";
import type { AppliedThreadConfigs, RefreshCheckRuns } from "../../src/rotation/index.js";

// Rotation's records that the fakes keep in memory, so what a use case records reads back as it.

export type FakeAppliedThreadConfigs = Readonly<{
    matches: Mock<AppliedThreadConfigs["matches"]>;
    read: Mock<AppliedThreadConfigs["read"]>;
    record: Mock<AppliedThreadConfigs["record"]>;
    configNames: Mock<AppliedThreadConfigs["configNames"]>;
    forget: Mock<AppliedThreadConfigs["forget"]>;
}>;

export type FakeRefreshCheckRuns = Readonly<{
    record: Mock<RefreshCheckRuns["record"]>;
    list: Mock<RefreshCheckRuns["list"]>;
}>;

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
    return {
        matches: vi
            .fn<AppliedThreadConfigs["matches"]>()
            .mockImplementation(
                async (config: ThreadConfig): Promise<boolean> =>
                    await Promise.resolve(JSON.stringify(applied.get(config.name)) === JSON.stringify(config)),
            ),
        read: vi
            .fn<AppliedThreadConfigs["read"]>()
            .mockImplementation(
                async (configName: string): Promise<ThreadConfig | undefined> =>
                    await Promise.resolve(applied.get(configName)),
            ),
        record: vi
            .fn<AppliedThreadConfigs["record"]>()
            .mockImplementation(async (config: ThreadConfig): Promise<void> => {
                applied.set(config.name, config);
                await Promise.resolve();
            }),
        configNames: vi
            .fn<AppliedThreadConfigs["configNames"]>()
            .mockImplementation(async (): Promise<readonly string[]> => await Promise.resolve([...applied.keys()])),
        forget: vi
            .fn<AppliedThreadConfigs["forget"]>()
            .mockImplementation(async (configNames: readonly string[]): Promise<void> => {
                for (const configName of configNames) {
                    applied.delete(configName);
                }

                await Promise.resolve();
            }),
    };
}

/** The refresh check's record of its runs, behaving like the stored one: `runs` recorded so far, oldest first. */
export function createFakeRefreshCheckRuns(runs: readonly Date[]): FakeRefreshCheckRuns {
    let recorded = [...runs];
    return {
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
