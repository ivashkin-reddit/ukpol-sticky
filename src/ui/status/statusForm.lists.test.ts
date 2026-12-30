import { describe, expect, it } from "vitest";
import { fieldNamed } from "../../../tests/support/formFields.js";
import type { ListProblem } from "../../configuration/views.js";
import { layOutStatus } from "./statusForm.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-04-21T10:00:00Z");
const PROBLEMS = 10;
const TOO_MANY_PINNED = "7 threads are pinned, but Reddit holds at most 6 highlights.";

describe("the status's lists", (): void => {
    it("shows every line of a long list", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const form = layOutStatus({
            changes: [],
            now: NOW,
            threadConfigs: {
                list: { kind: "readable", configs: [] },
                problems: Array.from({ length: PROBLEMS }, (): ListProblem => ({ kind: "tooManyPinned", count: 7 })),
                backup: { kind: "current", savedAt: undefined },
            },
            threads: undefined,
            notice: undefined,
        });

        expect(fieldNamed(form.fields, "thread-configs")?.defaultValue).toBe(
            [
                "0 of 10 running.",
                ...Array.from({ length: PROBLEMS }, (): string => TOO_MANY_PINNED),
                "Backup page: up to date.",
            ].join("\n"),
        );
    });
});
