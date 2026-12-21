import { describe, expect, it } from "vitest";
import type { ConfigPageProblem } from "../codecs/threadConfigsText.js";
import type { ListProblem } from "../domain/listProblems.js";
import { describeListProblem, describeTextProblem, problemField } from "./configProblemWording.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(describeListProblem, (): void => {
    it.for<readonly [ListProblem, string]>([
        [
            { kind: "tooManyRunning", count: 11 },
            "11 managed threads would run. At most 10 managed threads can run at once.",
        ],
        [
            { kind: "sharedSlot", slot: 2, configNames: ["a", "b"] },
            "a and b both ask for slot 2; each pinned thread needs its own slot. Paused and ended threads still reserve slots. Choose Not pinned on one to free its slot.",
        ],
        [
            { kind: "sharedSlot", slot: 2, configNames: ["a", "b", "c"] },
            "a, b and c all ask for slot 2; each pinned thread needs its own slot. Paused and ended threads still reserve slots. Choose Not pinned on one to free its slot.",
        ],
        [{ kind: "tooManyPinned", count: 7 }, "7 threads are pinned, but Reddit holds at most 6 highlights."],
        [
            { kind: "backupTooLarge", length: 512_345 },
            "Together the thread configs would fill 512,345 of the backup's 500,000 characters. Shorten a body or end note, or delete a paused thread.",
        ],
        [{ kind: "nameTaken", configName: "wc-01" }, "A thread named wc-01 already exists."],
        [{ kind: "deleted", configName: "wc-01" }, "wc-01 was deleted."],
        [
            { kind: "config", problem: { kind: "incompleteSchedule", configName: "wc-01" } },
            "Set both a frequency and a post time, or choose Only at the comment cap.",
        ],
        [
            {
                kind: "config",
                problem: { kind: "invalidValue", configName: "wc-01", reason: "its title is empty", field: "title" },
            },
            "wc-01: its title is empty.",
        ],
        [
            {
                kind: "config",
                problem: {
                    kind: "invalidDateFormat",
                    configName: "wc-01",
                    dateFormat: "qqqqq",
                    cause: new RangeError("bad"),
                },
            },
            "The date format `qqqqq` in the title is not a valid format string.",
        ],
        [
            { kind: "config", problem: { kind: "duplicateNames" } },
            "Two threads share a name; every name must be unique.",
        ],
        [
            { kind: "config", problem: { kind: "invalidSchema", errors: "data/0/maxComments must be >= 1" } },
            "The thread configs are invalid: data/0/maxComments must be >= 1.",
        ],
        [
            { kind: "config", problem: { kind: "sharedSlot", slot: 1, configNames: ["a", "b"] } },
            "a and b both ask for slot 1; each pinned thread needs its own slot. Paused and ended threads still reserve slots. Choose Not pinned on one to free its slot.",
        ],
        [
            { kind: "config", problem: { kind: "tooManyPinned", count: 7 } },
            "7 threads are pinned, but Reddit holds at most 6 highlights.",
        ],
    ])("words %j", TEST_OPTIONS, ([problem, words]: readonly [ListProblem, string]): void => {
        expect.assertions(1);

        expect(describeListProblem(problem)).toBe(words);
    });
});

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

describe(describeTextProblem, (): void => {
    it.for<readonly [ConfigPageProblem, string]>([
        [
            { kind: "invalidYaml", errors: [" Unexpected end ", "at line 2"] },
            "The text is not valid YAML: Unexpected end at line 2",
        ],
        [{ kind: "duplicateNames" }, "Two threads share a name; every name must be unique."],
    ])("words %j for the import form", TEST_OPTIONS, ([problem, expected]): void => {
        expect.assertions(1);

        expect(describeTextProblem(problem)).toBe(expected);
    });
});
