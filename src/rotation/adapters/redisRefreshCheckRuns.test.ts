import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { redisRefreshCheckRuns } from "./redisRefreshCheckRuns.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const RUN = new Date("2026-12-08T12:43:13.512Z");
const KEEP_SINCE = new Date("2026-11-30T12:43:13.512Z");

describe("redisRefreshCheckRuns().record", (): void => {
    it(
        "adds the run scored by its time, then drops the runs before the time it keeps from",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { redis } = createFakeDevvitContext();

            await redisRefreshCheckRuns(redis).record(RUN, KEEP_SINCE);

            expect(redis.zAdd).toHaveBeenCalledExactlyOnceWith("RefreshCheckRuns", {
                member: "2026-12-08T12:43:13.512Z",
                score: RUN.getTime(),
            });
            expect(redis.zRemRangeByScore).toHaveBeenCalledExactlyOnceWith(
                "RefreshCheckRuns",
                0,
                KEEP_SINCE.getTime() - 1,
            );
        },
    );
});

describe("redisRefreshCheckRuns().list", (): void => {
    it("reads every recorded run by its score, oldest first", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { redis } = createFakeDevvitContext();
        const earlier = new Date("2026-12-08T11:43:13.004Z");
        redis.zRange.mockResolvedValue([
            { member: earlier.toISOString(), score: earlier.getTime() },
            { member: RUN.toISOString(), score: RUN.getTime() },
        ]);

        await expect(redisRefreshCheckRuns(redis).list()).resolves.toStrictEqual([earlier, RUN]);
        expect(redis.zRange).toHaveBeenCalledExactlyOnceWith("RefreshCheckRuns", 0, -1, { by: "rank" });
    });

    it("reads none before the first run", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();

        await expect(redisRefreshCheckRuns(redis).list()).resolves.toStrictEqual([]);
    });
});
