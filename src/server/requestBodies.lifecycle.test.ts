import { describe, expect, it } from "vitest";
import { readAddFormEvent, readTextFormEvent, readThreadFormEvent } from "./requestBodies.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe("the lifecycle fields' readers", (): void => {
    it("read an age limit as a number, and a final note as a string", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const added = readAddFormEvent({ ageLimit: 24, finalNote: "Bye." });

        expect(readThreadFormEvent({ ageLimit: 48 }).ageLimit).toBe(48);
        expect(readTextFormEvent({ finalNote: "Thanks." }).finalNote).toBe("Thanks.");
        expect(added.ageLimit).toBe(24);
        expect(added.finalNote).toBe("Bye.");
    });

    it("read an age limit or final note of another type as absent", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(readThreadFormEvent({ ageLimit: "48" }).ageLimit).toBeUndefined();
        expect(readTextFormEvent({ finalNote: ["Thanks."] }).finalNote).toBeUndefined();
    });
});
