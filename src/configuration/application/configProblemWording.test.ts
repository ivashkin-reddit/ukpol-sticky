import { describe, expect, it } from "vitest";
import type { ConfigPageProblem } from "../codecs/threadConfigsText.js";
import { summarizeProblem } from "./configProblemWording.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SHARED_SLOT: ConfigPageProblem = { kind: "sharedSlot", slot: 1, configNames: ["weekly", "daily"] };
const TOO_MANY_PINNED: ConfigPageProblem = { kind: "tooManyPinned", count: 7 };

describe(summarizeProblem, (): void => {
    it.for<readonly [ConfigPageProblem, string]>([
        [{ kind: "invalidYaml", errors: ["line 1: private sample"] }, "invalid YAML"],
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
