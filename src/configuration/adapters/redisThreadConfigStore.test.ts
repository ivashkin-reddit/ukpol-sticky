import { describe, expect, it, vi } from "vitest";
import { REPLACE_ENTRY, THREAD_ENTRY } from "../../../tests/support/changeFixtures.js";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { fingerprint } from "../domain/fingerprint.js";
import type { ThreadConfig } from "../domain/threadConfig.js";
import { redisThreadConfigStore } from "./redisConfigStore.js";
import type { AddChangeInTransaction } from "./redisConfigStore.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const CONFIG: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };

describe("redisThreadConfigStore().begin", (): void => {
    it(
        "reads the list under a watch, then queues the list and its entry in one transaction",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { redis } = createFakeDevvitContext();
            redis.get.mockResolvedValue("[]");
            const addChange = vi.fn<AddChangeInTransaction>().mockResolvedValue(undefined);

            const transaction = await redisThreadConfigStore(redis, addChange).begin();

            expect(redis.watch).toHaveBeenCalledBefore(redis.get);
            expect(transaction.list).toStrictEqual({ kind: "readable", configs: [] });
            await expect(transaction.commit([CONFIG], THREAD_ENTRY)).resolves.toBe("committed");
            expect(redis.transaction.set.mock.calls).toStrictEqual([
                ["Configuration", JSON.stringify([CONFIG])],
                ["WebConfigSaved", "1"],
            ]);
            expect(addChange).toHaveBeenCalledExactlyOnceWith(redis.transaction.transaction, THREAD_ENTRY);
        },
    );

    it(
        "watches post ownership only for a confirmation that refers to a post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { redis } = createFakeDevvitContext();
            const store = redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>(), {
                always: ["writes"],
                livePost: ["posts", "handovers"],
            });
            await (await store.begin()).abandon();
            await (await store.begin("livePost")).abandon();

            expect(redis.watch.mock.calls).toStrictEqual([
                ["Configuration", "writes"],
                ["Configuration", "writes", "posts", "handovers"],
            ]);
        },
    );

    it(
        "checks Web ownership under the list watch and keeps a wiki save distinct",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { redis } = createFakeDevvitContext();
            const store = redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>().mockResolvedValue(undefined));
            const first = await store.begin();

            await expect(first.hasWebSave()).resolves.toBe(false);

            await first.commit([CONFIG], { ...REPLACE_ENTRY, source: "configPage" });

            expect(redis.transaction.set).toHaveBeenCalledExactlyOnceWith("Configuration", JSON.stringify([CONFIG]));

            const retry = await store.begin();
            redis.get.mockResolvedValueOnce("1");

            await expect(retry.hasWebSave()).resolves.toBe(true);
            expect(redis.get).toHaveBeenLastCalledWith("WebConfigSaved");

            await retry.abandon();
        },
    );

    it("queues every write between multi and exec", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { redis } = createFakeDevvitContext();
        const addChange = vi.fn<AddChangeInTransaction>().mockResolvedValue(undefined);

        await (await redisThreadConfigStore(redis, addChange).begin()).commit([CONFIG], THREAD_ENTRY);

        expect(redis.transaction.multi).toHaveBeenCalledBefore(redis.transaction.set);
        expect(addChange).toHaveBeenCalledBefore(redis.transaction.exec);
        expect(redis.set).not.toHaveBeenCalled();
    });

    it("reports a conflict when the watched list changed", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.transaction.exec.mockRejectedValue(new Error("2 UNKNOWN: redis: transaction failed"));

        const transaction = await redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>()).begin();

        await expect(transaction.commit([CONFIG], THREAD_ENTRY)).resolves.toBe("conflict");
    });

    it("throws any other failure", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        const reset = new Error("2 UNKNOWN: connection reset");
        redis.transaction.exec.mockRejectedValue(reset);

        const transaction = await redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>()).begin();

        await expect(transaction.commit([CONFIG], THREAD_ENTRY)).rejects.toBe(reset);
    });

    it("lets go of the watch when the change is abandoned", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();

        await (await redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>()).begin()).abandon();

        expect(redis.transaction.unwatch).toHaveBeenCalledExactlyOnceWith();
        expect(redis.transaction.exec).not.toHaveBeenCalled();
    });
});

describe("redisThreadConfigStore().read", (): void => {
    it("reads an absent list, with the fingerprint of nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await expect(redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>()).read()).resolves.toStrictEqual({
            list: { kind: "absent" },
            listFingerprint: fingerprint(null),
        });
    });

    it("reads a stored list, with the fingerprint of its stored text", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        const stored = JSON.stringify([CONFIG]);
        redis.get.mockResolvedValue(stored);

        await expect(redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>()).read()).resolves.toStrictEqual({
            list: { kind: "readable", configs: [CONFIG] },
            listFingerprint: fingerprint(stored),
        });
    });

    it.for<readonly [string, string]>([
        ["not json", 'Stored configuration (Redis key "Configuration") is not JSON.'],
        ['[{"name":"a"}]', 'Stored configuration (Redis key "Configuration") is invalid:'],
    ])("reads %s as unreadable, saying why", TEST_OPTIONS, async ([stored, reason]): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.get.mockResolvedValue(stored);

        const read = await redisThreadConfigStore(redis, vi.fn<AddChangeInTransaction>()).read();

        expect(read.list.kind === "unreadable" ? read.list.reason.startsWith(reason) : read.list.kind).toBe(true);
        expect(read.listFingerprint).toBe(fingerprint(stored));
    });
});
