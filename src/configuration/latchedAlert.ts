import type { AlertLatch, ModeratorAlert, NotifyModerators } from "../notifications/index.js";

/** Who an alert goes to, and the latch that keeps it to one. */
export type AlertPorts = Readonly<{ latch: AlertLatch; notifyModerators: NotifyModerators }>;

/**
 * Sends `alert` once while the latch is held; the latch lets concurrent invocations agree on one sender. `what` names
 * the alert in the errors this throws: "that the stored config cannot be read".
 */
export async function alertOnce(ports: AlertPorts, alert: ModeratorAlert, what: string): Promise<void> {
    if (!(await ports.latch.claim())) {
        return;
    }

    try {
        await ports.notifyModerators(alert);
    } catch (sendError: unknown) {
        // Release the claim, so the next attempt retries the alert.
        await ports.latch.release();
        throw new Error(`Could not alert moderators ${what}`, { cause: sendError });
    }

    try {
        await ports.latch.confirm();
    } catch (confirmError: unknown) {
        // The claim lapses on its own; releasing it now would send a second alert at the next attempt.
        throw new Error(`Moderators were alerted ${what}, but the alert could not be recorded as sent`, {
            cause: confirmError,
        });
    }
}
