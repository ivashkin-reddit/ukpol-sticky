import type { ThreadConfig } from "./domain/threadConfig.js";
import { alertOnce } from "./latchedAlert.js";
import { UnreadableConfigError } from "./ports.js";
import type { ConfigReadPorts } from "./ports.js";

/** Sends moderators one alert per broken stored copy; the latch lets concurrent readers agree on one sender. */
async function alertModeratorsOnce(ports: ConfigReadPorts, reason: string): Promise<void> {
    await alertOnce(
        { latch: ports.unreadableAlert, notifyModerators: ports.notifyModerators },
        {
            subject: "Sticky Manager cannot read its stored thread configs",
            bodyMarkdown: [
                "The app's stored copy of the thread configs cannot be read, so managed threads will not be refreshed or replaced at their comment caps.",
                "Open Sticky Manager threads and restore the latest backup with Import.",
                `Details: ${reason}`,
            ].join("\n\n"),
        },
        `that the stored thread configs cannot be read (${reason})`,
    );
}

async function readStoredConfigs(ports: ConfigReadPorts): Promise<readonly ThreadConfig[] | undefined> {
    try {
        return await ports.store.readConfigs();
    } catch (error: unknown) {
        if (error instanceof UnreadableConfigError) {
            await alertModeratorsOnce(ports, error.message);
        }

        throw error;
    }
}

/**
 * The accepted thread configs, or an empty list when none has been stored yet.
 * A stored copy that cannot be read throws an UnreadableConfigError rather than reading as empty: an empty list means
 * "every thread config removed", and the next refresh would forget every live post. Moderators get one alert asking
 * them to re-save the config page, which stores a fresh, validated copy.
 */
export async function getThreadConfigs(ports: ConfigReadPorts): Promise<readonly ThreadConfig[]> {
    const configs = await readStoredConfigs(ports);
    if (configs === undefined) {
        console.log("No thread configs are stored yet.");
        return [];
    }

    return configs;
}
