import { describe, expect, it, vi } from "vitest";
import { MOVE_ENTRY } from "../../../tests/support/changeFixtures.js";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import type { RetiredMarker } from "../ports.js";
import { redisRetirementRecord } from "./redisConfigStore.js";
import type { AddChangeInTransaction } from "./redisConfigStore.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const MARKER: RetiredMarker = {
    at: new Date("2026-11-20T03:00:00Z"),
    revisionId: "rev-5",
    noticeWritten: false,
    problemsAlerted: false,
};
const STORED_MARKER = JSON.stringify({ ...MARKER, at: "2026-11-20T03:00:00.000Z" });

describe("redisRetirementRecord().markRetired", (): void => {
    it(
        "sets the marker, adds the move and deletes the config page's revision records in one transaction",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { redis } = createFakeDevvitContext();
            const addChange = vi.fn<AddChangeInTransaction>().mockResolvedValue(undefined);

            await expect(redisRetirementRecord(redis, addChange).markRetired(MARKER, MOVE_ENTRY)).resolves.toBe(
                "marked",
            );
            expect(redis.watch).toHaveBeenCalledExactlyOnceWith("ConfigPageRetired");
            expect(redis.transaction.set).toHaveBeenCalledExactlyOnceWith("ConfigPageRetired", STORED_MARKER);
            expect(addChange).toHaveBeenCalledExactlyOnceWith(redis.transaction.transaction, MOVE_ENTRY);
            expect(redis.transaction.del).toHaveBeenCalledExactlyOnceWith("LastRevision", "LastRejectedRevision");
        },
    );

    it("answers already, writing nothing, when a marker is stored", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { redis } = createFakeDevvitContext();
        redis.get.mockResolvedValue(STORED_MARKER);

        await expect(
            redisRetirementRecord(redis, vi.fn<AddChangeInTransaction>()).markRetired(MARKER, MOVE_ENTRY),
        ).resolves.toBe("already");
        expect(redis.transaction.unwatch).toHaveBeenCalledExactlyOnceWith();
        expect(redis.transaction.exec).not.toHaveBeenCalled();
    });

    it("answers already when another invocation marks it meanwhile", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.transaction.exec.mockRejectedValue(new Error("2 UNKNOWN: redis: transaction failed"));

        await expect(
            redisRetirementRecord(redis, vi.fn<AddChangeInTransaction>()).markRetired(MARKER, MOVE_ENTRY),
        ).resolves.toBe("already");
    });
});

describe("redisRetirementRecord().read and update", (): void => {
    it("reads back a marker as written, and none when none is", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.get.mockResolvedValueOnce(STORED_MARKER).mockResolvedValueOnce(undefined);
        const record = redisRetirementRecord(redis, vi.fn<AddChangeInTransaction>());

        await expect(record.read()).resolves.toStrictEqual(MARKER);
        await expect(record.read()).resolves.toBeUndefined();
    });

    it("reads a marker with no revision", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.get.mockResolvedValue(
            JSON.stringify({ ...MARKER, at: "2026-11-20T03:00:00.000Z", revisionId: undefined }),
        );

        await expect(redisRetirementRecord(redis, vi.fn<AddChangeInTransaction>()).read()).resolves.toStrictEqual({
            ...MARKER,
            revisionId: undefined,
        });
    });

    it("refuses a stored value that is not a marker", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.get.mockResolvedValue('{"at":"2026-11-20T03:00:00.000Z"}');

        await expect(redisRetirementRecord(redis, vi.fn<AddChangeInTransaction>()).read()).rejects.toThrow(
            new TypeError(
                'The stored retirement marker (Redis key "ConfigPageRetired") is not one: {"at":"2026-11-20T03:00:00.000Z"}',
            ),
        );
    });

    it("rewrites the marker", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await redisRetirementRecord(redis, vi.fn<AddChangeInTransaction>()).update({ ...MARKER, noticeWritten: true });

        expect(redis.set).toHaveBeenCalledExactlyOnceWith(
            "ConfigPageRetired",
            JSON.stringify({ ...MARKER, at: "2026-11-20T03:00:00.000Z", noticeWritten: true }),
        );
    });
});
