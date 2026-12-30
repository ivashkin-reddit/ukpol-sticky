import { describe, it, expect } from "vitest";
import { matches, conflicts } from "./recoveryRules.js";
import type { PendingWrite } from "./recoveryRules.js";

const OPTIONS = { timeout: 1000 };
const WRITE: PendingWrite = { attempt: "a", kind: "post", version: "v", started: 2000, manual: false, content: "same" };
const TARGET = { id: "t3_result", appSlug: "Bot", subredditId: "t5_here" };

describe(matches, (): void => {
    it.for([
        { time: 999, now: 2000, accepted: false },
        { time: 1000, now: 2000, accepted: true },
        { time: 3000, now: 2000, accepted: true },
        { time: 3001, now: 2000, accepted: false },
        { time: 122000, now: 130000, accepted: true },
        { time: 122001, now: 130000, accepted: false },
    ] as const)("checks both the clock and attempted submit at $time", OPTIONS, ({ time, now, accepted }): void => {
        expect.assertions(1);
        expect(
            matches({ ...TARGET, authorName: "bot", removed: false, createdAt: new Date(time) }, WRITE, {
                ...TARGET,
                now,
            }),
        ).toBe(accepted);
    });
});

describe(conflicts, (): void => {
    it("rejects a known result or an overlapping submission for identical content", OPTIONS, (): void => {
        expect.assertions(5);

        const other = { ...WRITE, attempt: "b", started: 122000 };

        expect(conflicts(WRITE, TARGET.id, [WRITE])).toBe(false);
        expect(conflicts(WRITE, TARGET.id, [other])).toBe(true);
        expect(conflicts(WRITE, TARGET.id, [{ ...other, started: 123000 }])).toBe(true);
        expect(conflicts(WRITE, TARGET.id, [{ ...other, started: 123001 }])).toBe(false);
        expect(conflicts(WRITE, TARGET.id, [{ ...other, content: "other", result: TARGET.id }])).toBe(true);
    });
});
