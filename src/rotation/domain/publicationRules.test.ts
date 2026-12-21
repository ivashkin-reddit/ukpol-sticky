import { describe, expect, it } from "vitest";
import { publicationDeadline, recordPublication } from "./publicationRules.js";

const FIRST = { attempt: "first", started: 10_000 };
const SECOND = { attempt: "second", started: 20_000 };
const THIRD = { attempt: "third", started: 30_000 };
const TEST_OPTIONS = { timeout: 1000 };

describe(publicationDeadline, (): void => {
    it("releases the hold exactly fifteen minutes after the earliest attempt", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const state = { held: true, posts: [THIRD, FIRST, SECOND] };

        expect(publicationDeadline(state, 909_999)).toStrictEqual(new Date(910_000));
        expect(publicationDeadline(state, 910_000)).toBeUndefined();
    });
});

describe(recordPublication, (): void => {
    it("counts a recovered attempt once and drops expired attempts", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const state = { held: true, posts: [FIRST, SECOND, THIRD] };

        expect(recordPublication(state, THIRD, 910_000)).toStrictEqual({ held: false, posts: [SECOND, THIRD] });
    });
});
