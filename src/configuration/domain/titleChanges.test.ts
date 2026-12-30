import { describe, expect, it } from "vitest";
import { MODERATOR_CONTEXT, settingsOf, thread } from "../../../tests/support/threadChangeFixtures.js";
import { planChange } from "../application/evaluate.js";

const TEST_OPTIONS = { timeout: 1000 };

describe("longest rendered title through Add, Edit and Import", (): void => {
    it.for<readonly [number, string]>([
        [299, "planned"],
        [300, "planned"],
        [301, "refused"],
    ])("checks all three paths at %i characters", TEST_OPTIONS, ([length, expected]): void => {
        expect.assertions(3);

        const title = `${"x".repeat(length - "Wednesday 30 September 2026".length)}{{date EEEE d MMMM yyyy}}`;
        const config = thread("a", { title });
        const original = thread("a");

        expect(planChange([], { kind: "add", config }, MODERATOR_CONTEXT).kind).toBe(expected);
        expect(
            planChange(
                [original],
                { kind: "edit", configName: "a", settings: { ...settingsOf(original), title } },
                MODERATOR_CONTEXT,
            ).kind,
        ).toBe(expected);
        expect(
            planChange(
                [],
                { kind: "replace", source: "import", configs: [config], revisionId: undefined },
                MODERATOR_CONTEXT,
            ).kind,
        ).toBe(expected);
    });
});
