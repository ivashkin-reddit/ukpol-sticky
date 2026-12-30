import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import { redisLivePosts } from "./redisLivePosts.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const POST_ID = "t3_live";
const OLDER_ID = "t3_older";
const BAD_ID = "t3_bad";
const RECORD = { configName: "daily-thread", moderator: "mod_user", at: new Date("2026-11-15T10:02:00Z") };
const STORED_RECORD = JSON.stringify({ ...RECORD, at: "2026-11-15T10:02:00.000Z" });

describe("redisLivePosts() own text", (): void => {
    it("stores a post's own text record as JSON in the OwnText hash", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        await redisLivePosts(redis).setOwnText("t3_live", RECORD);

        expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("OwnText", { [POST_ID]: STORED_RECORD });
    });

    it("reads the record back", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.hGet.mockResolvedValue(STORED_RECORD);

        await expect(redisLivePosts(redis).getOwnText("t3_live")).resolves.toStrictEqual(RECORD);
        expect(redis.hGet).toHaveBeenCalledExactlyOnceWith("OwnText", "t3_live");
    });

    it(
        "reads all edit markers independently of the live mapping and skips unreadable entries",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { redis } = createFakeDevvitContext();
            const warn = silenceConsole("warn");
            redis.hGetAll.mockResolvedValue({
                [OLDER_ID]: STORED_RECORD,
                [BAD_ID]: "unreadable",
                [POST_ID]: STORED_RECORD,
            });

            await expect(redisLivePosts(redis).ownTextRecords()).resolves.toStrictEqual({
                [OLDER_ID]: RECORD,
                [POST_ID]: RECORD,
            });
            expect(redis.hGetAll).toHaveBeenCalledExactlyOnceWith("OwnText");
            expect(warn).toHaveBeenCalledExactlyOnceWith(
                "Ignored the own text record of post t3_bad, which cannot be read.",
            );
        },
    );

    it("reads no record for a post that has none", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.hGet.mockResolvedValue(undefined);

        await expect(redisLivePosts(redis).getOwnText("t3_live")).resolves.toBeUndefined();
    });

    it.for([
        "not json",
        "[]",
        JSON.stringify({ ...RECORD, at: 1 }),
        JSON.stringify({ moderator: "mod_user", at: "2026-11-15T10:02:00.000Z" }),
    ])("ignores the unreadable record %s, and logs it", TEST_OPTIONS, async (stored: string): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const { redis } = createFakeDevvitContext();
        redis.hGet.mockResolvedValue(stored);

        await expect(redisLivePosts(redis).getOwnText("t3_live")).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            `Ignored the own text record of post t3_live, which cannot be read.`,
        );
    });

    it("forgets a post's own text", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        await redisLivePosts(redis).forgetOwnText("t3_live");

        expect(redis.hDel).toHaveBeenCalledExactlyOnceWith("OwnText", ["t3_live"]);
    });
});
