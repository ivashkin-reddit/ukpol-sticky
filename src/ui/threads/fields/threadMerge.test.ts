import { describe, expect, it } from "vitest";
import { REGULAR_MT } from "../../../../tests/support/threadsWorld.js";
import {
    fieldFingerprint,
    fieldFingerprints,
    mergeOver,
    settingsFieldFingerprints,
    textFieldFingerprints,
} from "./threadMerge.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

interface Values {
    readonly title: string;
    readonly frequency: string;
    /** Undefined when the field was left empty. */
    readonly maxComments: number | undefined;
}

const FIELDS: readonly (keyof Values)[] = ["title", "frequency", "maxComments"];
const OPENED: Values = { title: "Weekly", frequency: "sundays", maxComments: 500 };

describe(fieldFingerprint, (): void => {
    it("is 8 hex characters, the same for the same value", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(fieldFingerprint("Weekly")).toMatch(/^[\da-f]{8}$/v);
        expect(fieldFingerprint("Weekly")).toBe(fieldFingerprint("Weekly"));
        expect(fieldFingerprint(undefined)).not.toBe(fieldFingerprint(""));
    });
});

describe("the fields' fingerprints a thread's forms carry", (): void => {
    it("are one per setting the thread form shows, in its order", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const opened = settingsFieldFingerprints(REGULAR_MT);
        const retitled = settingsFieldFingerprints({ ...REGULAR_MT, title: "New" });

        expect(opened).toHaveLength(8);
        expect(retitled.map((value: string, index: number): boolean => value === opened[index])).toStrictEqual([
            false,
            true,
            true,
            true,
            true,
            true,
            true,
            true,
        ]);
    });

    it("are one per text the text form shows: the body, the end note, then the final note", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const opened = textFieldFingerprints(REGULAR_MT);

        expect(opened).toHaveLength(3);
        expect(textFieldFingerprints({ ...REGULAR_MT, endNote: "Bye" })[0]).toBe(opened[0]);
    });
});

describe(mergeOver, (): void => {
    const opened = fieldFingerprints(OPENED, FIELDS);

    it(
        "gives each field the moderator left as opened its value now, and keeps each field they changed",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            // The moderator changed the comment cap; another moderator changed the title meanwhile.
            const submitted: Values = { ...OPENED, maxComments: 1000 };
            const current: Values = { ...OPENED, title: "Weekly megathread" };

            expect(mergeOver({ submitted, current, opened, fields: FIELDS })).toStrictEqual({
                values: { title: "Weekly megathread", frequency: "sundays", maxComments: 1000 },
                clashing: [],
            });
        },
    );

    it("keeps the moderator's value where both changed a field, and names it", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const submitted: Values = { ...OPENED, title: "Mine", frequency: "daily" };
        const current: Values = { ...OPENED, title: "Theirs" };

        expect(mergeOver({ submitted, current, opened, fields: FIELDS })).toStrictEqual({
            values: { title: "Mine", frequency: "daily", maxComments: 500 },
            clashing: ["title"],
        });
    });

    it("tells a field left empty from one the moderator emptied", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const submitted: Values = { ...OPENED, maxComments: undefined };
        const current: Values = { ...OPENED, maxComments: 600 };

        expect(mergeOver({ submitted, current, opened, fields: FIELDS })).toStrictEqual({
            values: { ...OPENED, maxComments: undefined },
            clashing: ["maxComments"],
        });
    });

    it.for<readonly [string, readonly string[]]>([
        ["none", []],
        ["one too few", opened.slice(1)],
        ["one too many", [...opened, "0123abcd"]],
    ])("cannot merge when the form carried %s of the fields' fingerprints", TEST_OPTIONS, ([, carried]): void => {
        expect.assertions(1);

        expect(mergeOver({ submitted: OPENED, current: OPENED, opened: carried, fields: FIELDS })).toBeUndefined();
    });
});
