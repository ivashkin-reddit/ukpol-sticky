import { describe, expect, it } from "vitest";
import { readHelpFormEvent } from "./requestBodies.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(readHelpFormEvent, (): void => {
    it("reads the topic chosen, and not the read-only text a client sends back", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readHelpFormEvent({ topic: ["pins"], topicText: "anything a client sends" })).toStrictEqual({
            topic: "pins",
        });
    });

    it.for<readonly [string, unknown]>([
        ["a bare string", "pins"],
        ["two choices", ["pins", "status"]],
        ["a number", [42]],
        ["nothing", undefined],
    ])("reads %s as no topic", TEST_OPTIONS, ([, topic]): void => {
        expect.assertions(1);

        expect(readHelpFormEvent({ topic })).toStrictEqual({ topic: undefined });
    });
});
