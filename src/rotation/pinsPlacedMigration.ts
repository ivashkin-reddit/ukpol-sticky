import type { RotationPorts } from "./ports.js";

/**
 * Records, for each thread config with an applied version, that version's pin as the one its live post was placed for:
 * what the refresh compared a pin change against before the pin placed had its own record. Run at the upgrade, before
 * any refresh, so a refresh that fails before its first success cannot record its new pin as applied, and so as
 * placed, over it. Safe to repeat: it records what the pin placed already reads as.
 */
export async function seedPinsPlaced(ports: Pick<RotationPorts, "appliedThreadConfigs">): Promise<void> {
    const configNames = await ports.appliedThreadConfigs.configNames();
    const seeded = await Promise.all(
        configNames.map(async (configName: string): Promise<boolean> => {
            const pin = await ports.appliedThreadConfigs.readPinPlaced(configName);
            if (pin === undefined) {
                return false;
            }

            await ports.appliedThreadConfigs.recordPinPlaced(configName, pin);
            return true;
        }),
    );
    console.log(
        `Recorded the pin placed for ${String(seeded.filter(Boolean).length)} of ${String(configNames.length)} thread configs with an applied version.`,
    );
}
