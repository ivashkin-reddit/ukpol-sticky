import { describe, expect, it } from "vitest";
import type { ThreadEntry } from "../../../changes/index.js";
import { describeRefreshReason } from "./describeConfigSave.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe("describeRefreshReason's lifecycle entries", (): void => {
    it("says who ended a thread, or why Sticky Manager did", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const ended: ThreadEntry = {
            kind: "thread",
            at: new Date("2026-12-08T10:00:00Z"),
            moderator: "mod_user",
            action: "ended",
            configName: "a",
            fields: [],
        };

        expect(describeRefreshReason(ended)).toBe("u/mod_user ended it");
        expect(describeRefreshReason({ ...ended, moderator: undefined, endedBecause: { kind: "rotationTime" } })).toBe(
            "Sticky Manager ended it: its sunset came at its rotation time",
        );
    });

    it("says who started a thread again", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const started: ThreadEntry = {
            kind: "thread",
            at: new Date("2026-12-08T10:00:00Z"),
            moderator: "mod_user",
            action: "startedAgain",
            configName: "a",
            fields: [],
        };

        expect(describeRefreshReason(started)).toBe("u/mod_user started it again");
    });
});
