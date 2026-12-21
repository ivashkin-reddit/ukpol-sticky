import { describe, expect, it } from "vitest";
import { MODERATOR_CONTEXT, PLANNED_AT, settingsOf, thread } from "../../../tests/support/threadChangeFixtures.js";
import { planChange } from "../application/evaluate.js";
import { describeEffects, diffLists } from "./changeEntry.js";
import type { ThreadChange } from "./threadChange.js";
import type { ThreadConfig } from "./threadConfig.js";

// Ending a thread, starting it again, and setting or cancelling a sunset, as planned changes.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const END_NOW: ThreadChange = { kind: "end", configName: "a", finalNote: "Thanks.", endedBecause: undefined };

function actionOf(stored: ThreadConfig, settings: Partial<ThreadConfig>): string | undefined {
    const change: ThreadChange = { kind: "edit", configName: "a", settings: { ...settingsOf(stored), ...settings } };
    const plan = planChange([stored], change, MODERATOR_CONTEXT);
    return plan.kind === "planned" && plan.entry.kind === "thread" ? plan.entry.action : undefined;
}

describe("the end change", (): void => {
    it(
        "ends the thread, clears its sunset, saves its final note, and asks for no refresh: its maker ends the live post",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            expect(planChange([thread("a", { sunset: true })], END_NOW, MODERATOR_CONTEXT)).toStrictEqual({
                kind: "planned",
                configs: [thread("a", { enabled: false, ended: true, finalNote: "Thanks." })],
                entry: {
                    kind: "thread",
                    at: PLANNED_AT,
                    moderator: "mod_user",
                    action: "ended",
                    configName: "a",
                    fields: [{ field: "finalNote", before: undefined, after: "7 characters" }],
                },
                // End now's request, or the refresh that found the thread due, ends the live post holding the thread's
                // lock: a refresh requested here would race it for the lock.
                effects: { refresh: [], stop: [], forget: [] },
                warnings: [],
            });
        },
    );

    it("records an ending Sticky Manager made on its own, with why and no moderator", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const change: ThreadChange = { ...END_NOW, finalNote: "", endedBecause: { kind: "ageLimit", hours: 48 } };
        const plan = planChange([thread("a")], change, { at: PLANNED_AT, moderator: undefined });

        expect(plan.kind === "planned" ? plan.entry : undefined).toStrictEqual({
            kind: "thread",
            at: PLANNED_AT,
            moderator: undefined,
            action: "ended",
            configName: "a",
            fields: [],
            endedBecause: { kind: "ageLimit", hours: 48 },
        });
    });

    it("changes nothing for a thread already ended so", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const ended = thread("a", { enabled: false, ended: true, finalNote: "Thanks." });

        expect(planChange([ended], END_NOW, MODERATOR_CONTEXT)).toStrictEqual({ kind: "unchanged" });
    });

    it("refuses a final note that links a new post", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const change: ThreadChange = { ...END_NOW, finalNote: "See {{new post}}" };

        expect(planChange([thread("a")], change, MODERATOR_CONTEXT)).toStrictEqual({
            kind: "refused",
            problems: [
                {
                    kind: "config",
                    problem: {
                        kind: "invalidValue",
                        configName: "a",
                        reason: "its final note has a {{new post}} link, but an ending has no new post",
                        field: "finalNote",
                    },
                },
            ],
        });
    });
});

describe("lifecycle actions", (): void => {
    it.for<readonly [ThreadConfig, Partial<ThreadConfig>, string]>([
        [thread("a"), { sunset: true }, "sunsetSet"],
        [thread("a", { sunset: true }), { sunset: null }, "sunsetCancelled"],
        [thread("a", { enabled: false, ended: true }), { enabled: true, ended: null }, "startedAgain"],
    ])("names a save of %j changing %j as %s", TEST_OPTIONS, ([stored, settings, action]): void => {
        expect.assertions(1);

        expect(actionOf(stored, settings)).toBe(action);
    });

    it("counts a thread an import ends as changed, not paused, and refreshes it", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const before = [thread("a")];
        const after = [thread("a", { enabled: false, ended: true })];

        expect(diffLists(before, after)).toStrictEqual({
            added: [],
            changed: ["a"],
            deleted: [],
            paused: [],
            resumed: [],
        });
        expect(describeEffects({ before, after })).toStrictEqual({ refresh: ["a"], stop: [], forget: [] });
    });
});
