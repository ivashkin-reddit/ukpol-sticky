import { describe, expect, it, vi } from "vitest";
import { createFakeRotationPorts } from "../../tests/support/fakeRotationPorts.js";
import type { ThreadConfig } from "../configuration/index.js";
import { seedPinsPlaced } from "./pinsPlacedMigration.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const DAILY: ThreadConfig = { name: "daily", enabled: true, title: "Daily", maxComments: 100, slot: 2, body: "Body" };
const WEEKLY: ThreadConfig = { ...DAILY, name: "weekly", slot: null, sticky: true };

describe(seedPinsPlaced, (): void => {
    it("records each applied version's pin as placed, and says how many", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = vi.spyOn(console, "log").mockImplementation((): undefined => undefined);
        const fakes = createFakeRotationPorts([DAILY, WEEKLY]);

        await seedPinsPlaced(fakes.ports);

        expect(fakes.appliedThreadConfigs.recordPinPlaced).toHaveBeenCalledWith("daily", { kind: "slot", slot: 2 });
        expect(fakes.appliedThreadConfigs.recordPinPlaced).toHaveBeenCalledWith("weekly", { kind: "keepSlot" });
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "Recorded the pin placed for 2 of 2 thread configs with an applied version.",
        );
    });

    it("records nothing where no version is applied", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        vi.spyOn(console, "log").mockImplementation((): undefined => undefined);
        const fakes = createFakeRotationPorts([]);

        await seedPinsPlaced(fakes.ports);

        expect(fakes.appliedThreadConfigs.recordPinPlaced).not.toHaveBeenCalled();
    });
});
