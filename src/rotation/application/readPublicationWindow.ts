import type { ThreadConfig } from "../../configuration/index.js";
import { publicationDeadline } from "../domain/publicationRules.js";
import { checkWindow, recoveryBeforeWindow } from "../domain/refreshRules.js";
import type { Recovery } from "../domain/refreshRules.js";
import type { PendingRefresh, WriteJournal } from "../ports.js";

/** Job times for this thread only. A different thread can have the same hold deadline. */
export function pendingRunTimesOf(name: string, pending: readonly PendingRefresh[]): Date[] {
    return pending
        .filter((job: PendingRefresh): boolean => job.configName === name)
        .map((job: PendingRefresh): Date => job.runAt);
}

type WindowReader = Pick<WriteJournal, "window">;
export async function heldUntil(
    name: string,
    ports: Readonly<{ journal: WindowReader; now: () => number }>,
): Promise<Date | undefined> {
    const state = await ports.journal.window(name);
    return state.held ? publicationDeadline(state, ports.now()) : undefined;
}

/** Read the window only when it can affect the decision. Both consumers use the same snapshot time. */
export async function readRecovery(
    config: ThreadConfig,
    facts: Readonly<{ handover: boolean; pending: readonly Date[]; now: Date }>,
    journal: Pick<WriteJournal, "read" | "window">,
): Promise<Recovery> {
    const first = recoveryBeforeWindow(await journal.read(config.name), config.enabled, facts.handover);
    return first ?? checkWindow(await journal.window(config.name), facts.pending, facts.now);
}
