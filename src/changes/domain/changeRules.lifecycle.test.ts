import { describe, expect, it } from "vitest";
import { describeEndingReason, describeThreadAction, lastChangeOf } from "./changeRules.js";
import type { Change, EndingReason, ThreadAction } from "./changeRules.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(describeEndingReason, (): void => {
    it.for<readonly [EndingReason, string]>([
        [{ kind: "ageLimit", hours: 48 }, "its age limit of 48 hours passed"],
        [{ kind: "ageLimit", hours: 1 }, "its age limit of 1 hour passed"],
        [{ kind: "commentCap", commentCap: 500, sunset: false }, "it reached its comment cap of 500"],
        [{ kind: "commentCap", commentCap: 500, sunset: true }, "its sunset came at its comment cap of 500"],
        [{ kind: "rotationTime" }, "its sunset came at its rotation time"],
    ])("words %j", TEST_OPTIONS, ([reason, words]): void => {
        expect.assertions(1);

        expect(describeEndingReason(reason)).toBe(words);
    });
});

describe(describeThreadAction, (): void => {
    it.for<readonly [ThreadAction, string]>([
        ["changed", "changed thread config a"],
        ["paused", "paused thread config a"],
        ["ended", "ended thread config a"],
        ["startedAgain", "started thread config a again"],
        ["sunsetSet", "set a sunset on thread config a"],
        ["sunsetCancelled", "cancelled the sunset of thread config a"],
    ])("words %s", TEST_OPTIONS, ([action, words]): void => {
        expect.assertions(1);

        expect(describeThreadAction(action, "thread config a")).toBe(words);
    });
});

describe("lastChangeOf and Rotate now", (): void => {
    it("leaves a Rotate now out: it changes no thread config", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const rotated: Change = {
            kind: "rotation",
            at: new Date("2026-12-08T10:00:00Z"),
            moderator: "mod_user",
            configName: "regular-mt",
            retired: { id: "t3_old", title: "Old" },
            published: { id: "t3_new", title: "New" },
        };

        expect(lastChangeOf("regular-mt", [rotated], rotated.at)).toBeUndefined();
    });
});
