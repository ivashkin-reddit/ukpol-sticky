import { describe, it, expect, vi } from "vitest";
import { createFakeAlertLatch } from "../../../tests/support/fakeAlertLatch.js";
import type { NotifyModerators } from "../ports.js";
import { alertOnce } from "./alertOnce.js";

const ALERT = { subject: "no job", bodyMarkdown: "repair needed" };
const OPTIONS = { timeout: 1000 };

describe(alertOnce, (): void => {
    it("delivers only one concurrent claim", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const stored = createFakeAlertLatch();
        const notifyModerators = vi.fn<NotifyModerators>().mockResolvedValue(undefined);
        const ports = { latch: stored.latch, notifyModerators };
        await Promise.all([alertOnce(ports, ALERT, "about jobs"), alertOnce(ports, ALERT, "about jobs")]);

        expect(notifyModerators).toHaveBeenCalledExactlyOnceWith(ALERT);
        expect(stored.confirm).toHaveBeenCalledExactlyOnceWith();
    });

    it("releases only failures before delivery", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const stored = createFakeAlertLatch();
        const notifyModerators = vi
            .fn<NotifyModerators>()
            .mockRejectedValueOnce(new Error("send"))
            .mockResolvedValue(undefined);
        stored.confirm.mockRejectedValueOnce(new Error("confirm"));
        const ports = { latch: stored.latch, notifyModerators };

        await expect(alertOnce(ports, ALERT, "about jobs")).rejects.toThrow("Could not alert moderators");
        await expect(alertOnce(ports, ALERT, "about jobs")).rejects.toThrow("could not be recorded");

        await alertOnce(ports, ALERT, "about jobs");

        expect(stored.release).toHaveBeenCalledExactlyOnceWith();
        expect(notifyModerators).toHaveBeenCalledTimes(2);
    });
});
