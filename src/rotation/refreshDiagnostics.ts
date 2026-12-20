import { subMinutes } from "date-fns";
import type { RefreshStatusStore } from "./ports.js";

// Allow half an hour of drift. A gap can mean a failed check or status write as well as a missed invocation.
const CHECK_GAP_MINUTES = 90;

/** Preserve the previous due time in the log before rescheduling overwrites it. Diagnostics must not stop recovery. */
export async function logUpgradeStatus(status: RefreshStatusStore): Promise<void> {
    try {
        const { lastCheckAt, lastSuccessAt, nextRefreshAt } = await status.read();
        console.log(
            `Before upgrade rescheduling, last hourly check ${lastCheckAt?.toISOString() ?? "unknown"}, ` +
                `last successful refresh ${lastSuccessAt?.toISOString() ?? "unknown"}, ` +
                `next refresh due ${nextRefreshAt?.toISOString() ?? "unknown"}.`,
        );
    } catch (error: unknown) {
        console.error("Could not read the refresh status on upgrade.", error);
    }
}

/** Only a check that finished its work advances the timestamp. The first check after upgrade has no baseline. */
export async function recordCompletedCheck(status: RefreshStatusStore): Promise<void> {
    const now = new Date();
    try {
        const { lastCheckAt } = await status.read();
        if (lastCheckAt !== undefined && lastCheckAt.getTime() < subMinutes(now, CHECK_GAP_MINUTES).getTime()) {
            console.warn(
                `Gap between recorded hourly refresh checks from ${lastCheckAt.toISOString()} to ${now.toISOString()}.`,
            );
        }
        await status.recordCheck(now);
    } catch (error: unknown) {
        console.error("Could not record the hourly refresh check.", error);
    }
}
