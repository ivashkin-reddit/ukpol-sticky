import { vi } from "vitest";
import type { Mock } from "vitest";
import type { AlertLatch } from "../../src/notifications/index.js";

export interface FakeAlertLatch {
    readonly latch: AlertLatch;
    readonly claim: Mock<AlertLatch["claim"]>;
    readonly confirm: Mock<AlertLatch["confirm"]>;
    readonly release: Mock<AlertLatch["release"]>;
}

/** An alert latch that behaves like the real one: a claim succeeds until it is released. */
export function createFakeAlertLatch(): FakeAlertLatch {
    const latch = { held: false };
    const claim = vi.fn<AlertLatch["claim"]>().mockImplementation(async (): Promise<boolean> => {
        const free = !latch.held;
        latch.held = true;
        return await Promise.resolve(free);
    });
    const confirm = vi.fn<AlertLatch["confirm"]>().mockResolvedValue(undefined);
    const release = vi.fn<AlertLatch["release"]>().mockImplementation(async (): Promise<void> => {
        latch.held = false;
        await Promise.resolve();
    });
    return { latch: { claim, confirm, release }, claim, confirm, release };
}
