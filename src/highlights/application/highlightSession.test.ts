import { describe, expect, it, vi } from "vitest";
import type { HighlightLock, HighlightSession } from "../ports.js";
import { HighlightsBusy, withHighlightSession } from "./highlightSession.js";

const TEST_OPTIONS = { timeout: 1000 };

describe(withHighlightSession, (): void => {
    it("takes no lock for a read and only one for an entire transfer", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const release = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
        const lock = vi.fn<HighlightLock>().mockResolvedValue(release);
        await withHighlightSession(lock, async (): Promise<void> => {
            await Promise.resolve();
        });

        expect(lock).not.toHaveBeenCalled();

        await withHighlightSession(lock, async ({ reserveHighlights }: HighlightSession): Promise<void> => {
            await Promise.all([reserveHighlights(), reserveHighlights()]);
            await reserveHighlights();
        });

        expect(lock).toHaveBeenCalledExactlyOnceWith();
        expect(release).toHaveBeenCalledExactlyOnceWith();
    });

    it("reports a competing writer without running its pin", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const lock = vi.fn<HighlightLock>().mockResolvedValue(undefined);
        const pin = vi.fn<() => void>();

        await expect(
            withHighlightSession(lock, async ({ reserveHighlights }: HighlightSession): Promise<void> => {
                await reserveHighlights();
                pin();
            }),
        ).rejects.toBeInstanceOf(HighlightsBusy);
        expect(pin).not.toHaveBeenCalled();
    });

    it("keeps the pin result if releasing its lock fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const log = vi.spyOn(console, "error").mockImplementation((): undefined => undefined);
        const release = vi.fn<() => Promise<void>>().mockRejectedValue(new Error("failure"));
        const lock = vi.fn<HighlightLock>().mockResolvedValue(release);

        await expect(
            withHighlightSession(lock, async ({ reserveHighlights }: HighlightSession): Promise<string> => {
                await reserveHighlights();
                return "changed";
            }),
        ).resolves.toBe("changed");
        expect(log).toHaveBeenCalledExactlyOnceWith(
            "Could not release the highlights lock. It expires on its own within two minutes.",
        );
    });

    it("releases the list when a Reddit operation fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const release = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
        const lock = vi.fn<HighlightLock>().mockResolvedValue(release);

        await expect(
            withHighlightSession(lock, async ({ reserveHighlights }: HighlightSession): Promise<void> => {
                await reserveHighlights();
                throw new Error("failed pin");
            }),
        ).rejects.toThrow("failed pin");
        expect(release).toHaveBeenCalledExactlyOnceWith();
    });
});
