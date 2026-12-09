import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import type { Change } from "../domain/changeRules.js";
import { redisChangeHistory } from "./redisChangeHistory.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const AT = new Date("2026-12-08T10:00:00Z");
const ENDED: Change = {
    kind: "thread",
    at: AT,
    moderator: undefined,
    action: "ended",
    configName: "budget",
    fields: [],
    endedBecause: { kind: "ageLimit", hours: 48 },
};
const ROTATED: Change = {
    kind: "rotation",
    at: AT,
    moderator: "mod_user",
    configName: "regular-mt",
    retired: { id: "t3_old", title: "Old" },
    published: { id: "t3_new", title: "New" },
};

function stored(change: Change): string {
    return JSON.stringify({ ...change, at: change.at.toISOString() });
}

describe("redisChangeHistory's lifecycle entries", (): void => {
    it("reads back an ending Sticky Manager made, and a Rotate now", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { redis } = createFakeDevvitContext();
        redis.zRange.mockResolvedValue([
            { member: stored(ENDED), score: 0 },
            { member: stored(ROTATED), score: 0 },
        ]);

        await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([ENDED, ROTATED]);
    });

    it("skips, with a warning, an ending whose reason cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const { redis } = createFakeDevvitContext();
        const broken = JSON.stringify({
            kind: "thread",
            at: AT.toISOString(),
            action: "ended",
            configName: "budget",
            fields: [],
            endedBecause: { kind: "whim" },
        });
        redis.zRange.mockResolvedValue([{ member: broken, score: 0 }]);

        await expect(redisChangeHistory(redis).all()).resolves.toStrictEqual([]);
    });
});
