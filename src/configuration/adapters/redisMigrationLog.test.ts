import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { redisMigrationLog } from "./redisMigrationLog.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const MIGRATION_ID = "retire-config-page";

describe(redisMigrationLog, (): void => {
    it("reads the applied migrations from the AppliedMigrations hash", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.hGetAll.mockResolvedValue({ [MIGRATION_ID]: "2026-11-20T03:00:00.000Z" });

        await expect(redisMigrationLog(redis).applied()).resolves.toStrictEqual(new Set([MIGRATION_ID]));
        expect(redis.hGetAll).toHaveBeenCalledExactlyOnceWith("AppliedMigrations");
    });

    it("records a migration with when it finished", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await redisMigrationLog(redis).record(MIGRATION_ID, new Date("2026-11-20T03:00:00Z"));

        expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("AppliedMigrations", {
            [MIGRATION_ID]: "2026-11-20T03:00:00.000Z",
        });
    });
});
