import { describe, expect, it } from "vitest";
import { getSchedule } from "../../configuration/index.js";
import { getRotationTime } from "./rotationRules.js";

const OPTIONS = { timeout: 1000 };
const base = {
    name: "Monthly",
    enabled: true,
    title: "Monthly",
    postTime: "08:00",
    maxComments: 120,
    frequency: "monthly",
    body: "Body",
} as const;

describe("monthly UTC dates", (): void => {
    it.for([
        ["31", "2026-01-31T08:00", "2026-02-28"],
        ["31", "2026-02-28T08:00", "2026-03-31"],
        ["31", "2028-01-31T08:00", "2028-02-29"],
        ["last", "2026-12-31T08:00", "2027-01-31"],
        ["1", "2026-12-01T07:59", "2026-12-01"],
        ["first-monday", "2026-12-25T08:00", "2027-01-04"],
        ["last-sunday", "2026-12-19T14:30", "2026-12-27"],
        ["fourth-friday", "2026-12-24T23:55", "2026-12-25"],
    ] as const)(
        "calculates %s after %s",
        OPTIONS,
        ([monthly, date, expected]: readonly [string, string, string]): void => {
            expect.assertions(1);

            const schedule = getSchedule({ ...base, monthly });

            expect.assert(schedule !== undefined);

            expect(getRotationTime(new Date(`${date}:00Z`), schedule).toISOString()).toBe(`${expected}T08:00:00.000Z`);
        },
    );
});
