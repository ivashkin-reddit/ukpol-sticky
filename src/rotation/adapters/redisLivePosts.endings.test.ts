import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { redisLivePosts } from "./redisLivePosts.js";

// The endings not yet finished, in the PendingEndings hash, kept stable as live state.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ENDING = { postId: "t3_live", finalNote: "This thread has ended.", finalNoteId: "t1_note" };

describe("redisLivePosts' endings", (): void => {
    it("saves an ending as JSON under its thread config, and reads it back", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        redis.hGetAll.mockResolvedValue({ budget: JSON.stringify(ENDING) });

        await redisLivePosts(redis).saveEnding("budget", ENDING);

        expect(redis.hSet).toHaveBeenCalledExactlyOnceWith("PendingEndings", { budget: JSON.stringify(ENDING) });
        await expect(redisLivePosts(redis).endings()).resolves.toStrictEqual({ budget: ENDING });
    });

    it("forgets an ending, and the endings of thread configs it forgets", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();

        await redisLivePosts(redis).forgetEnding("budget");
        await redisLivePosts(redis).forget(["daily"], []);

        expect(redis.hDel).toHaveBeenCalledWith("PendingEndings", ["budget"]);
        expect(redis.hDel).toHaveBeenCalledWith("PendingEndings", ["daily"]);
    });

    it(
        "names a thread config with an unfinished ending among those it holds",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { redis } = createFakeDevvitContext();
            redis.hKeys.mockImplementation(
                async (key: string): Promise<string[]> =>
                    await Promise.resolve(key === "PendingEndings" ? ["budget"] : ["daily"]),
            );

            await expect(redisLivePosts(redis).configNames()).resolves.toStrictEqual(["daily", "budget"]);
        },
    );

    it("refuses a stored ending that is not one, naming its thread config", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.hGetAll.mockResolvedValue({ budget: JSON.stringify({ postId: 7 }) });

        await expect(redisLivePosts(redis).endings()).rejects.toThrow(
            new TypeError('The stored ending of thread config budget is not an ending: {"postId":7}'),
        );
    });
});
