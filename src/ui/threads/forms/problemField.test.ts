import { describe, expect, it } from "vitest";
import type { ListProblem } from "../../../configuration/views.js";
import { problemField } from "./problemField.js";

const TEST_OPTIONS = { timeout: 1000 };

describe(problemField, (): void => {
    it.for<readonly [ListProblem, ReturnType<typeof problemField>]>([
        [{ kind: "config", problem: { kind: "incompleteSchedule", configName: "a" } }, "postTime"],
        [
            { kind: "config", problem: { kind: "invalidValue", configName: "a", reason: "r", field: "endNote" } },
            "endNote",
        ],
        [
            {
                kind: "config",
                problem: { kind: "invalidDateFormat", configName: "a", dateFormat: "q", cause: new RangeError("q") },
            },
            "title",
        ],
        [{ kind: "config", problem: { kind: "sharedSlot", slot: 1, configNames: ["a", "b"] } }, "pin"],
        [{ kind: "config", problem: { kind: "invalidSchema", errors: "e" } }, undefined],
        [{ kind: "config", problem: { kind: "duplicateNames" } }, undefined],
        [{ kind: "sharedSlot", slot: 1, configNames: ["a", "b"] }, "pin"],
        [{ kind: "tooManyPinned", count: 7 }, "pin"],
        [{ kind: "tooManyRunning", count: 11 }, "then"],
        [{ kind: "backupTooLarge", length: 500_001 }, "body"],
        [{ kind: "nameTaken", configName: "a" }, "name"],
        [{ kind: "deleted", configName: "a" }, undefined],
    ])(
        "places %j beside %s",
        TEST_OPTIONS,
        ([problem, field]: readonly [ListProblem, ReturnType<typeof problemField>]): void => {
            expect.assertions(1);

            expect(problemField(problem)).toBe(field);
        },
    );
});
