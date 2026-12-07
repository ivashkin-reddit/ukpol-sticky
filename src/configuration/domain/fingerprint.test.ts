import { describe, expect, it } from "vitest";
import { canonicalJson, fingerprint } from "./fingerprint.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(canonicalJson, (): void => {
    it("writes every object's keys in order, nested ones too", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(canonicalJson({ b: "x", nested: { d: 2, c: 1 }, a: [{ f: 1, e: 2 }] })).toBe(
            '{"a":[{"e":2,"f":1}],"b":"x","nested":{"c":1,"d":2}}',
        );
    });

    it("writes undefined as undefined, apart from null", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(canonicalJson(undefined)).toBe("undefined");
        expect(canonicalJson(null)).toBe("null");
    });
});

describe(fingerprint, (): void => {
    it("is 16 hex characters, the same whatever order the keys were written in", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(fingerprint({ a: 1, b: "x" })).toMatch(/^[\da-f]{16}$/v);
        expect(fingerprint({ b: "x", nested: { d: 2, c: 1 }, a: 1 })).toBe(
            fingerprint({ a: 1, b: "x", nested: { c: 1, d: 2 } }),
        );
    });

    it("differs when any value differs, nested or not", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(fingerprint({ a: [1, 2] })).not.toBe(fingerprint({ a: [2, 1] }));
        expect(fingerprint("text")).not.toBe(fingerprint("text "));
        expect(fingerprint({ a: { b: 1 } })).not.toBe(fingerprint({ a: { b: 2 } }));
    });

    it("leaves out an undefined member, as JSON does", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(fingerprint({ a: 1, b: undefined })).toBe(fingerprint({ a: 1 }));
    });

    it("tells undefined from null and from no value", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(fingerprint(undefined)).not.toBe(fingerprint(null));
        expect(fingerprint(undefined)).toMatch(/^[\da-f]{16}$/v);
    });
});
