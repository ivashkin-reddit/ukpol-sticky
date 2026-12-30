import { describe, expect, it } from "vitest";
import { MODERATOR_CONTEXT, settingsOf, thread } from "../../../tests/support/threadChangeFixtures.js";
import { planChange } from "../application/evaluate.js";
import type { ThreadChange } from "./threadChange.js";
import type { ThreadConfig } from "./threadConfig.js";
import { withoutUnset } from "./withoutUnset.js";

// The lifecycle fields stored one way, and carried by every save that does not change them.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** The list a change would store; empty when it is refused or changes nothing. */
function plannedList(stored: readonly ThreadConfig[], change: ThreadChange): readonly ThreadConfig[] {
    const plan = planChange(stored, change, MODERATOR_CONTEXT);
    return plan.kind === "planned" ? plan.configs : [];
}

describe("withoutUnset's lifecycle fields", (): void => {
    it("keeps a sunset, an ending, an age limit and a final note only when set", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const unset = thread("a", { sunset: false, ended: null, ageLimit: null, finalNote: "", maxComments: null });
        const set = thread("a", { sunset: true, ended: true, ageLimit: 48, finalNote: "Ended." });

        expect(withoutUnset(unset)).toStrictEqual({ name: "a", enabled: true, title: "a title", body: "a body" });
        expect(withoutUnset(set)).toStrictEqual({
            name: "a",
            enabled: true,
            title: "a title",
            body: "a body",
            ended: true,
            sunset: true,
            ageLimit: 48,
            maxComments: 500,
            finalNote: "Ended.",
        });
    });
});

describe("a save's lifecycle fields", (): void => {
    it("keeps the final note through a settings save, and the sunset the settings carry", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const stored = thread("a", { sunset: true, finalNote: "Ended." });
        const settings = { ...settingsOf(stored), title: "New" };

        expect(plannedList([stored], { kind: "edit", configName: "a", settings })).toStrictEqual([
            { ...stored, title: "New" },
        ]);
    });

    it("saves the final note with the texts", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const texts = { body: "a body", endNote: null, finalNote: "Thanks, all." };

        expect(plannedList([thread("a")], { kind: "editText", configName: "a", texts })).toStrictEqual([
            thread("a", { finalNote: "Thanks, all." }),
        ]);
    });
});
