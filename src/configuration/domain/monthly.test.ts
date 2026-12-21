import { describe, expect, it } from "vitest";
import { checkThreadConfigs } from "./threadConfigChecks.js";

const base = {
    name: "Monthly",
    enabled: true,
    title: "Monthly",
    postTime: "08:00",
    maxComments: 120,
    frequency: "monthly",
    body: "Body",
};

describe("monthly rule", (): void => {
    it.for(["", "32", "fifth-friday", "0", "first", "2.5"])(
        "refuses invalid monthly rule %s",
        { timeout: 1000 },
        (monthly: string): void => {
            expect.assertions(1);
            expect(checkThreadConfigs([{ ...base, monthly }]).kind).toBe("invalid");
        },
    );

    it("requires a rule for monthly schedules only", { timeout: 1000 }, (): void => {
        expect.assertions(3);
        expect(checkThreadConfigs([base]).kind).toBe("invalid");
        expect(checkThreadConfigs([{ ...base, monthly: "31" }]).kind).toBe("valid");
        expect(checkThreadConfigs([{ ...base, frequency: "daily", monthly: "31" }]).kind).toBe("invalid");
    });
});
