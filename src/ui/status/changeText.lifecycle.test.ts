import { describe, expect, it } from "vitest";
import type { Change, ThreadEntry } from "../../changes/index.js";
import { describeChange } from "./changeText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const AT = new Date("2026-12-08T10:00:00Z");

function threadEntry(action: "ended" | "startedAgain" | "sunsetCancelled" | "sunsetSet"): ThreadEntry {
    return { kind: "thread", at: AT, moderator: "mod_user", action, configName: "regular-mt", fields: [] };
}

describe("describeChange's lifecycle entries", (): void => {
    it.for<readonly [Change, string]>([
        [threadEntry("ended"), "2026-12-08 10:00 UTC, u/mod_user ended thread config regular-mt."],
        [threadEntry("startedAgain"), "2026-12-08 10:00 UTC, u/mod_user started thread config regular-mt again."],
        [threadEntry("sunsetSet"), "2026-12-08 10:00 UTC, u/mod_user set a sunset on thread config regular-mt."],
        [
            threadEntry("sunsetCancelled"),
            "2026-12-08 10:00 UTC, u/mod_user cancelled the sunset of thread config regular-mt.",
        ],
        [
            { ...threadEntry("ended"), moderator: undefined, endedBecause: { kind: "ageLimit", hours: 48 } },
            "2026-12-08 10:00 UTC, Sticky Manager ended thread config regular-mt: its age limit of 48 hours passed.",
        ],
        [
            {
                kind: "rotation",
                at: AT,
                moderator: "mod_user",
                configName: "regular-mt",
                retired: { id: "t3_old", title: "Old" },
                published: { id: "t3_new", title: "New" },
            },
            '2026-12-08 10:00 UTC, u/mod_user rotated thread config regular-mt now: "New" replaced "Old".',
        ],
    ])("words %j", TEST_OPTIONS, ([change, words]): void => {
        expect.assertions(1);

        expect(describeChange(change)).toBe(words);
    });

    it("names the other fields a start again changed", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const started: Change = {
            kind: "thread",
            at: AT,
            moderator: "mod_user",
            action: "startedAgain",
            configName: "regular-mt",
            fields: [{ field: "title", before: "Old", after: "New" }],
        };

        expect(describeChange(started)).toBe(
            "2026-12-08 10:00 UTC, u/mod_user started thread config regular-mt again, and changed its title.",
        );
    });
});
