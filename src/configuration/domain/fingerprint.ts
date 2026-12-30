import { createHash } from "node:crypto";

// A fingerprint tells whether a stored value changed since a form showed it: one value always gives one fingerprint,
// whatever order its keys were written in. It guards against lost updates between moderators, not against tampering:
// the server checks every value a form sends against stored state anyway.

const FINGERPRINT_LENGTH = 16;

function byKey(first: readonly [string, unknown], second: readonly [string, unknown]): number {
    if (first[0] === second[0]) {
        return 0;
    }

    return first[0] < second[0] ? -1 : 1;
}

/** `value` with every object's keys in code-unit order and undefined members left out, as JSON would leave them. */
function canonical(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(canonical);
    }

    if (typeof value === "object" && value !== null) {
        return Object.fromEntries(
            Object.entries(value)
                .filter(([, member]: readonly [string, unknown]): boolean => member !== undefined)
                .toSorted(byKey)
                .map(([key, member]: readonly [string, unknown]): [string, unknown] => [key, canonical(member)]),
        );
    }

    return value;
}

/**
 * A value's canonical JSON: the same for equal values, whatever order their keys were written in. Two stored values are
 * equal exactly when their canonical JSON is.
 */
export function canonicalJson(value: unknown): string {
    // JSON has no undefined: JSON.stringify gives undefined for it, though its declared type says string.
    return value === undefined ? "undefined" : JSON.stringify(canonical(value));
}

/** The fingerprint of a stored value: the first 16 hex characters of the SHA-256 of its canonical JSON. */
export function fingerprint(value: unknown): string {
    return createHash("sha256").update(canonicalJson(value)).digest("hex").slice(0, FINGERPRINT_LENGTH);
}
