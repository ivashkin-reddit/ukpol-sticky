import { describe, expect, it, vi } from "vitest";
import { findDateToken, publicationTitle, renderTitle, titleLengthBound } from "./titleTemplate.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };
const NOW = new Date("2026-04-21T10:00:00Z");

describe(findDateToken, (): void => {
    it("returns undefined for a title without a date token", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(findDateToken("Daily thread")).toBeUndefined();
    });

    it("returns the token text and its date-fns format string", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(findDateToken("Daily thread {{date yyyy-MM-dd}}")).toStrictEqual({
            text: "{{date yyyy-MM-dd}}",
            dateFormat: "yyyy-MM-dd",
        });
    });
});

describe(publicationTitle, (): void => {
    it.for([299, 300])("accepts a rendered title of %i characters", TEST_OPTIONS, (length: number): void => {
        expect.assertions(1);

        const prefix = "x".repeat(length - 10);

        expect(publicationTitle(`${prefix}{{date yyyy-MM-dd}}`, new Date("2028-02-29T08:00:00Z"))).toBe(
            `${prefix}2028-02-29`,
        );
    });

    it("rejects a blank result and a 301-character title", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect((): string => publicationTitle("  ", NOW)).toThrow("Title");
        expect((): string => publicationTitle("x".repeat(301), NOW)).toThrow("Title");
    });

    it("allows for long weekdays and months alongside numeric months and literals", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(titleLengthBound("{{date 'On' EEEE d MMMM yyyy M}}")).toBe("On Wednesday 30 September 2026 12".length);
    });
});

describe(renderTitle, (): void => {
    it("returns a title without a date token unchanged", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(renderTitle("Daily thread", NOW)).toBe("Daily thread");
    });

    it("replaces the date token with the formatted date", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(renderTitle("Daily thread for {{date EEEE d MMMM yyyy}}", NOW)).toBe(
            "Daily thread for Tuesday 21 April 2026",
        );
    });

    it("keeps dollar sequences in the formatted date literally", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        // `$&` in a replacement string would re-insert the matched token; the replacer function must not.
        expect(renderTitle("Price {{date 'US$&'}}", NOW)).toBe("Price US$&");
    });

    it.for(["UTC", "Europe/London", "Pacific/Auckland"])(
        "uses UTC for the date and bound in %s",
        TEST_OPTIONS,
        (zone: string): void => {
            expect.assertions(2);

            vi.stubEnv("TZ", zone);
            const template = "{{date EEEE d MMMM yyyy}}";

            expect(renderTitle(template, new Date("2026-09-30T23:30:00Z"))).toBe("Wednesday 30 September 2026");
            expect(titleLengthBound(template)).toBe(27);
        },
    );
});
