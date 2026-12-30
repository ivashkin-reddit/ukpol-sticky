import { describe, expect, it } from "vitest";
import { MOVE_ENTRY, OWN_TEXT_ENTRY, REPLACE_ENTRY, THREAD_ENTRY } from "../../../tests/support/changeFixtures.js";
import { keptTitle, lastChangeOf, latestKept, oldestKept } from "./changeRules.js";
import type { Change } from "./changeRules.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-11-11T22:00:00Z");

function changeAt(at: Date): Change {
    return {
        kind: "pin",
        at,
        moderator: "mod_user",
        action: "pinned",
        post: { id: "t3_a", title: "A post" },
        fromSlot: undefined,
        toSlot: 2,
        label: "Event",
        unpinned: undefined,
    };
}

describe(latestKept, (): void => {
    it("returns the newest first, up to the count asked for", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const changes = [
            changeAt(new Date("2026-11-10T00:00:00Z")),
            changeAt(new Date("2026-11-11T00:00:00Z")),
            changeAt(new Date("2026-11-09T00:00:00Z")),
        ];

        expect(latestKept(changes, NOW, 2).map((change: Change): string => change.at.toISOString())).toStrictEqual([
            "2026-11-11T00:00:00.000Z",
            "2026-11-10T00:00:00.000Z",
        ]);
    });

    it("keeps a change from exactly 30 days ago and skips an older one", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const oldest = changeAt(new Date("2026-10-12T22:00:00Z"));

        expect(latestKept([changeAt(new Date("2026-10-12T21:59:59Z")), oldest], NOW, 5)).toStrictEqual([oldest]);
    });

    it("never returns more than 50", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const many = Array.from({ length: 60 }, (_unused: unknown, index: number): Change =>
            changeAt(new Date(NOW.getTime() - index * 1000)),
        );

        expect(latestKept(many, NOW, 100)).toHaveLength(50);
    });

    it("returns none from none", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(latestKept([], NOW, 5)).toStrictEqual([]);
    });
});

describe(oldestKept, (): void => {
    it("is 30 days before now", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(oldestKept(NOW).toISOString()).toBe("2026-10-12T22:00:00.000Z");
    });
});

describe(keptTitle, (): void => {
    it("keeps a title of up to 300 characters whole", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(keptTitle("x".repeat(300))).toBe("x".repeat(300));
    });

    it("cuts a longer title to 300 characters, ending in an ellipsis", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(keptTitle("x".repeat(301))).toBe(`${"x".repeat(299)}…`);
    });
});

describe(lastChangeOf, (): void => {
    it("does not attribute a conflict to an expired change before the next hourly trim", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const oldest = { ...THREAD_ENTRY, at: oldestKept(NOW) };
        const before = { ...THREAD_ENTRY, at: new Date(oldest.at.getTime() - 1) };

        expect(lastChangeOf("regular-mt", [oldest], NOW)).toStrictEqual(oldest);
        expect(lastChangeOf("regular-mt", [before], NOW)).toBeUndefined();
    });

    it("finds the newest entry naming the thread config, whatever its kind", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const changes = [OWN_TEXT_ENTRY, THREAD_ENTRY, REPLACE_ENTRY, MOVE_ENTRY];

        expect(lastChangeOf("regular-mt", changes, OWN_TEXT_ENTRY.at)).toStrictEqual(OWN_TEXT_ENTRY);
        expect(lastChangeOf("regular-mt", [THREAD_ENTRY, REPLACE_ENTRY], OWN_TEXT_ENTRY.at)).toStrictEqual(
            REPLACE_ENTRY,
        );
        expect(lastChangeOf("unnamed-mt", changes, OWN_TEXT_ENTRY.at)).toBeUndefined();
    });

    it.for(["wc-01", "regular-mt", "old-mt", "quiet-mt", "back-mt"])(
        "finds a replacement naming %s in any of its lists",
        TEST_OPTIONS,
        (configName: string): void => {
            expect.assertions(1);

            expect(
                lastChangeOf(configName, [REPLACE_ENTRY, MOVE_ENTRY, changeAt(NOW)], OWN_TEXT_ENTRY.at),
            ).toStrictEqual(REPLACE_ENTRY);
        },
    );
});
