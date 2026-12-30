import { describe, expect, it, vi } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import type { ThreadConfig } from "../../configuration/index.js";
import { redisAppliedThreadConfigs } from "./redisAppliedThreadConfigs.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CONFIG: ThreadConfig = { name: "daily-thread", enabled: true, title: "Daily", maxComments: 100, body: "Body" };

describe(redisAppliedThreadConfigs, (): void => {
    it("matches a thread config against the version recorded under its name", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { redis } = createFakeDevvitContext();
        redis.hGet.mockResolvedValue(JSON.stringify(CONFIG));
        const applied = redisAppliedThreadConfigs(redis);

        await expect(applied.matches(CONFIG)).resolves.toBe(true);
        await expect(applied.matches({ ...CONFIG, body: "Edited body" })).resolves.toBe(false);
        expect(redis.hGet).toHaveBeenLastCalledWith("AppliedThreadConfigsByName", "daily-thread");
    });

    it(
        "matches a thread config whatever order the recorded version's keys were written in",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            // An import stores every thread config in the backup page's key order, while the version its last refresh
            // applied keeps the order it was stored in then.
            const { redis } = createFakeDevvitContext();
            redis.hGet.mockResolvedValue(
                '{"body":"Body","maxComments":100,"title":"Daily","enabled":true,"name":"daily-thread"}',
            );
            const applied = redisAppliedThreadConfigs(redis);

            await expect(applied.matches(CONFIG)).resolves.toBe(true);
            await expect(applied.matches({ ...CONFIG, maxComments: 200 })).resolves.toBe(false);
        },
    );

    it("matches nothing against a recorded version that is not JSON", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.hGet.mockResolvedValue("not json");

        await expect(redisAppliedThreadConfigs(redis).matches(CONFIG)).resolves.toBe(false);
    });

    it(
        "matches nothing before a refresh of the thread config recorded a version",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { redis } = createFakeDevvitContext();

            await expect(redisAppliedThreadConfigs(redis).matches(CONFIG)).resolves.toBe(false);
        },
    );

    it("reads the pin recorded as placed", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.hGet.mockImplementation(
            async (key: string): Promise<string | undefined> =>
                await Promise.resolve(key === "PinsPlacedByName" ? '{"kind":"slot","slot":2}' : undefined),
        );

        await expect(redisAppliedThreadConfigs(redis).readPinPlaced("daily-thread")).resolves.toStrictEqual({
            kind: "slot",
            slot: 2,
        });
        expect(redis.hGet).toHaveBeenCalledExactlyOnceWith("PinsPlacedByName", "daily-thread");
    });

    it(
        "falls back to the applied version's pin while none is recorded as placed",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { redis } = createFakeDevvitContext();
            redis.hGet.mockImplementation(
                async (key: string): Promise<string | undefined> =>
                    await Promise.resolve(
                        key === "AppliedThreadConfigsByName" ? JSON.stringify({ ...CONFIG, sticky: true }) : undefined,
                    ),
            );

            await expect(redisAppliedThreadConfigs(redis).readPinPlaced("daily-thread")).resolves.toStrictEqual({
                kind: "keepSlot",
            });
        },
    );

    it("reads no pin when neither is recorded", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await expect(redisAppliedThreadConfigs(redis).readPinPlaced("daily-thread")).resolves.toBeUndefined();
    });

    it("falls back, warning, when the pin placed cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warn = vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);
        const { redis } = createFakeDevvitContext();
        redis.hGet.mockImplementation(
            async (key: string): Promise<string | undefined> =>
                await Promise.resolve(key === "PinsPlacedByName" ? '{"kind":"slot","slot":9}' : JSON.stringify(CONFIG)),
        );

        await expect(redisAppliedThreadConfigs(redis).readPinPlaced("daily-thread")).resolves.toStrictEqual({
            kind: "none",
        });
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            "The pin placed for thread config daily-thread cannot be read, so its applied version's pin is used.",
        );
    });

    it.for([
        ["not JSON", "not json", "data/0 must be object"],
        ["not a thread config", '{"name":"x"}', "data/0 must have required property 'enabled'"],
    ])(
        "reads no pin from an applied version %s, and warns",
        TEST_OPTIONS,
        async ([, stored, errors]: readonly string[]): Promise<void> => {
            expect.assertions(2);

            const warn = vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);
            const { redis } = createFakeDevvitContext();
            redis.hGet.mockImplementation(
                async (key: string): Promise<string | undefined> =>
                    await Promise.resolve(key === "AppliedThreadConfigsByName" ? stored : undefined),
            );

            await expect(redisAppliedThreadConfigs(redis).readPinPlaced("daily-thread")).resolves.toBeUndefined();
            expect(warn).toHaveBeenCalledExactlyOnceWith(
                `The applied version of thread config daily-thread cannot be read, so its pin is left as it is: ${String(errors)}`,
            );
        },
    );

    it("records the pin placed under a name, as JSON", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await redisAppliedThreadConfigs(redis).recordPinPlaced("daily-thread", { kind: "slot", slot: 3 });

        expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("PinsPlacedByName", {
            "daily-thread": '{"kind":"slot","slot":3}',
        });
    });

    it("records a thread config under its name, as JSON", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        await redisAppliedThreadConfigs(redis).record(CONFIG);

        expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("AppliedThreadConfigsByName", {
            "daily-thread": JSON.stringify(CONFIG),
        });
    });

    it(
        "keeps the replaced version's pin as the pin placed when none is recorded, before recording the new version",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            // As after an upgrade from before the pin placed had its own record: the applied version's pin is it.
            const { redis } = createFakeDevvitContext();
            redis.hGet.mockImplementation(
                async (key: string): Promise<string | undefined> =>
                    await Promise.resolve(
                        key === "AppliedThreadConfigsByName" ? JSON.stringify({ ...CONFIG, slot: 2 }) : undefined,
                    ),
            );

            await redisAppliedThreadConfigs(redis).record({ ...CONFIG, slot: 4 });

            expect(redis.hSetNX).toHaveBeenCalledExactlyOnceWith(
                "PinsPlacedByName",
                "daily-thread",
                '{"kind":"slot","slot":2}',
            );
            expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("AppliedThreadConfigsByName", {
                "daily-thread": JSON.stringify({ ...CONFIG, slot: 4 }),
            });
            expect(redis.hSetNX).toHaveBeenCalledBefore(redis.hSet);
        },
    );

    it("leaves a recorded pin placed as it is when it records a new version", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.hGet.mockImplementation(
            async (key: string): Promise<string | undefined> =>
                await Promise.resolve(
                    key === "PinsPlacedByName" ? '{"kind":"slot","slot":3}' : JSON.stringify({ ...CONFIG, slot: 2 }),
                ),
        );

        await redisAppliedThreadConfigs(redis).record({ ...CONFIG, slot: 4 });

        expect(redis.hSetNX).not.toHaveBeenCalled();
    });

    it("lists the names of the thread configs recorded", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.hKeys.mockResolvedValue(["daily-thread", "weekly-thread"]);

        await expect(redisAppliedThreadConfigs(redis).configNames()).resolves.toStrictEqual([
            "daily-thread",
            "weekly-thread",
        ]);
    });

    it(
        "forgets the named thread configs and their pins placed, and touches nothing for none",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { redis } = createFakeDevvitContext();
            const applied = redisAppliedThreadConfigs(redis);
            await applied.forget([]);
            await applied.forget(["daily-thread", "weekly-thread"]);

            expect(redis.hDel.mock.calls).toStrictEqual([
                ["AppliedThreadConfigsByName", ["daily-thread", "weekly-thread"]],
                ["PinsPlacedByName", ["daily-thread", "weekly-thread"]],
            ]);
        },
    );
});
