import { describe, expect, it } from "vitest";
import { describeProblemForStatus, summarizeProblem } from "./configProblemWording.js";
import type { ConfigPageProblem } from "./domain/threadConfigsText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SHARED_SLOT: ConfigPageProblem = { kind: "sharedSlot", slot: 1, configNames: ["weekly", "daily"] };
const TOO_MANY_PINNED: ConfigPageProblem = { kind: "tooManyPinned", count: 7 };

describe(describeProblemForStatus, (): void => {
    it.for<readonly [ConfigPageProblem, string]>([
        [
            { kind: "invalidYaml", errors: ["Document 1: bad indentation  ", "Document 2: unexpected end"] },
            "The page contains invalid YAML: Document 1: bad indentation Document 2: unexpected end",
        ],
        [
            { kind: "invalidSchema", errors: "data/0 must have required property 'body'" },
            "The config is invalid: data/0 must have required property 'body'.",
        ],
        [
            { kind: "incompleteSchedule", configName: "daily" },
            "Config daily must define both frequency and postTime, or omit both to refresh only when maxComments is reached.",
        ],
        [
            { kind: "invalidDateFormat", configName: "daily", dateFormat: "yyyy-qqqqq", cause: new RangeError("bad") },
            "The date format `yyyy-qqqqq` in config daily is not a valid format string.",
        ],
        [{ kind: "duplicateNames" }, "Two configs share a name; every config name must be unique."],
        [
            { kind: "invalidValue", configName: "daily", reason: "its title is empty", field: "title" },
            'Config "daily" is invalid: its title is empty.',
        ],
        [SHARED_SLOT, "Configs weekly and daily both ask for slot 1; each pinned config needs its own slot."],
        [TOO_MANY_PINNED, "7 enabled configs are pinned, but Reddit holds at most 6 highlights."],
    ])(
        "words the %j problem for the status",
        TEST_OPTIONS,
        ([problem, text]: readonly [ConfigPageProblem, string]): void => {
            expect.assertions(1);

            expect(describeProblemForStatus(problem)).toBe(text);
        },
    );
});

describe(summarizeProblem, (): void => {
    it.for<readonly [ConfigPageProblem, string]>([
        [SHARED_SLOT, "thread configs weekly and daily share slot 1"],
        [TOO_MANY_PINNED, "7 enabled thread configs are pinned; at most 6 can be"],
    ])(
        "words the %j problem for the log",
        TEST_OPTIONS,
        ([problem, text]: readonly [ConfigPageProblem, string]): void => {
            expect.assertions(1);

            expect(summarizeProblem(problem)).toBe(text);
        },
    );
});
