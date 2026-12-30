import { describe, it, expect } from "vitest";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { thread, PLANNED_AT } from "../../../../tests/support/threadChangeFixtures.js";
import { fingerprint } from "../../../configuration/index.js";
import { preview } from "./preview.js";

const OPTIONS = { timeout: 1000 };

describe(preview, (): void => {
    it(
        "returns facts to the form and keeps the review token stable for an open monthly preview",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const config = thread("monthly", {
                frequency: "monthly",
                monthly: "31",
                postTime: "16:00",
                slot: 1,
                sticky: true,
            });
            const { ports } = createFakeRotationPorts();
            const result = await preview(config, { ...ports, now: (): number => PLANNED_AT.getTime() });

            expect(result.token).toBe(
                fingerprint([
                    config,
                    undefined,
                    false,
                    [],
                    undefined,
                    config.title,
                    undefined,
                    ["Rotates 2026-11-30 16:00 UTC", "Rotates 2026-12-31 16:00 UTC", "Rotates 2027-01-31 16:00 UTC"],
                ]),
            );
            expect(result).not.toHaveProperty("text");
            expect(result).toMatchObject({ pin: { kind: "requested", slot: 1 }, effect: { kind: "publish" } });
            expect(result).toHaveProperty(["dates", 0, "at"], new Date("2026-11-30T16:00:00Z"));
        },
    );
});
