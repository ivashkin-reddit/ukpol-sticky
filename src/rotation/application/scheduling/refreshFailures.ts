import { INVALID_PUBLICATION_TITLE, UnreadableConfigError } from "../../../configuration/index.js";
import { failureKind } from "../../../diagnostics/index.js";
import { HIGHLIGHTS_OCCUPIED } from "../../../highlights/index.js";
import { alertOnce } from "../../../notifications/index.js";
import type { AlertLatch } from "../../../notifications/index.js";
import type { RotationPorts } from "../../ports.js";
import { CHECK_REDDIT } from "../publication/redditWrite.js";

export type ThreadFailureAlertPorts = Pick<RotationPorts, "notifyModerators" | "threadFailureAlert">;

export type RefreshFailureAlertPorts = Pick<RotationPorts, "notifyModerators" | "refreshFailureAlert">;

/** A moderator alert about failed refreshes, sent once until its latch is released. */
interface FailureAlert {
    readonly latch: AlertLatch;
    readonly subject: string;
    /** The paragraphs before the failure's details. */
    readonly explanation: readonly string[];
}

// Only fixed app instructions or a locally built check summary may enter Status and modmail.
const INSTRUCTIONS = [CHECK_REDDIT, HIGHLIGHTS_OCCUPIED, INVALID_PUBLICATION_TITLE];

function singleFailure(error: unknown): string {
    const instruction =
        error instanceof Error ? INSTRUCTIONS.find((text: string): boolean => text === error.message) : undefined;
    return instruction ?? failureKind(error);
}

export class CheckFailures extends Error {
    public constructor(failures: readonly Readonly<{ configName: string; error: unknown }>[]) {
        const details = failures.map((failure): string => `${failure.configName}: ${singleFailure(failure.error)}`);
        const subject = failures.length === 1 ? "thread config" : "thread configs";
        super(`Could not check ${subject} ${details.join("; ")}`, { cause: failures[0]?.error });
    }
}

/** A failure in one line, for alerts and the refresh status. */
export function describeFailure(error: unknown): string {
    return error instanceof CheckFailures ? error.message : singleFailure(error);
}

/** Sends `alert` about `error`, once until its latch is released. */
async function alertModerators(
    notifyModerators: RotationPorts["notifyModerators"],
    alert: FailureAlert,
    error: unknown,
): Promise<void> {
    // Configuration alerts moderators to unreadable thread configs itself.
    if (error instanceof UnreadableConfigError) {
        return;
    }

    const reason = describeFailure(error);
    await alertOnce(
        { latch: alert.latch, notifyModerators },
        { subject: alert.subject, bodyMarkdown: [...alert.explanation, `Details: ${reason}`].join("\n\n") },
        `that a refresh failed (${reason})`,
    );
}

/**
 * Runs `step` and returns what it gives; if it fails, `alert` goes to moderators (once until its latch is released) and
 * the failure is passed on.
 */
async function alertingOnFailure<Result>(
    notifyModerators: RotationPorts["notifyModerators"],
    alert: FailureAlert,
    step: () => Promise<Result>,
): Promise<Result> {
    try {
        return await step();
    } catch (error: unknown) {
        await alertModerators(notifyModerators, alert, error);
        throw error;
    }
}

/**
 * Runs a refresh of the named thread config and returns what it gives; if it fails, moderators are alerted about that
 * thread config (once until it refreshes successfully again) and the failure is passed on.
 */
export async function alertingOnThreadFailure<Result>(
    ports: ThreadFailureAlertPorts,
    configName: string,
    step: () => Promise<Result>,
): Promise<Result> {
    return await alertingOnFailure(
        ports.notifyModerators,
        {
            latch: ports.threadFailureAlert(configName),
            subject: `Sticky Manager failed to refresh ${configName}`,
            explanation: [
                `A refresh of thread config ${configName} failed. If it interrupted a rotation, the thread is part-way through it: its old post may be unpinned and not yet replaced, or its new post not yet pinned and the old one not yet locked. If it interrupted an ending, the live post may still lack its final note, or be pinned or unlocked.`,
                "Check Reddit before retrying. If the result of a post or note is uncertain, open Sticky Manager threads to review it. Other failures retry within 15 minutes. It sends no further alert about this thread config until it refreshes successfully.",
            ],
        },
        step,
    );
}

/** Report an interrupted write using only the app’s own recovery instructions. */
export async function reportInterruptedWrite(ports: ThreadFailureAlertPorts, name: string): Promise<void> {
    await alertModerators(
        ports.notifyModerators,
        {
            latch: ports.threadFailureAlert(name),
            subject: `Sticky Manager needs review for ${name}`,
            explanation: ["An interrupted post or note has no recorded result. Automatic publication is on hold."],
        },
        new Error(CHECK_REDDIT),
    );
}

export async function alertingOnRefreshFailure(
    ports: RefreshFailureAlertPorts,
    step: () => Promise<void>,
): Promise<void> {
    await alertingOnFailure(
        ports.notifyModerators,
        {
            latch: ports.refreshFailureAlert,
            subject: "Sticky Manager could not schedule its refreshes",
            explanation: [
                "Sticky Manager could not check or schedule its refreshes, so a managed thread may not rotate on time.",
                "It tries again at the next hourly check. It sends no further alert of this kind until a check succeeds.",
            ],
        },
        step,
    );
}
