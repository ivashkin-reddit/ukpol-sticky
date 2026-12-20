import { describe, expect, it } from "vitest";
import { freezeTime } from "../../tests/support/fakeClock.js";
import { createFakeRotationPorts } from "../../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import { logUpgradeStatus, recordCompletedCheck } from "./refreshDiagnostics.js";

const TEST_OPTIONS = { timeout: 1000 };
const NOW = "2026-04-21T12:43:00Z";

describe("hourly refresh check diagnostics", (): void => {
    it("records a first check without inferring earlier gaps", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime(NOW);
        const warnSpy = silenceConsole("warn");
        const { refreshStatus } = createFakeRotationPorts();
        await recordCompletedCheck(refreshStatus);

        expect(refreshStatus.recordCheck).toHaveBeenCalledExactlyOnceWith(new Date(NOW));
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("allows 90 minutes between checks", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime(NOW);
        const warnSpy = silenceConsole("warn");
        const { refreshStatus } = createFakeRotationPorts();
        refreshStatus.read.mockResolvedValue({
            lastCheckAt: new Date("2026-04-21T11:13:00Z"),
            lastRefresh: undefined,
            lastSuccessAt: undefined,
            nextRefreshAt: undefined,
        });
        await recordCompletedCheck(refreshStatus);

        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("reports a gap longer than 90 minutes with both recorded times", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime(NOW);
        const warnSpy = silenceConsole("warn");
        const { refreshStatus } = createFakeRotationPorts();
        refreshStatus.read.mockResolvedValue({
            lastCheckAt: new Date("2026-04-21T10:43:00Z"),
            lastRefresh: undefined,
            lastSuccessAt: undefined,
            nextRefreshAt: undefined,
        });
        await recordCompletedCheck(refreshStatus);

        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            "Gap between recorded hourly refresh checks from 2026-04-21T10:43:00.000Z to 2026-04-21T12:43:00.000Z.",
        );
        expect(refreshStatus.recordCheck).toHaveBeenCalledExactlyOnceWith(new Date(NOW));
    });

    it("does not fail a completed check when recording fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const errorSpy = silenceConsole("error");
        const { refreshStatus } = createFakeRotationPorts();
        const failure = new Error("Redis unavailable");
        refreshStatus.recordCheck.mockRejectedValueOnce(failure);
        await recordCompletedCheck(refreshStatus);

        expect(errorSpy).toHaveBeenCalledExactlyOnceWith("Could not record the hourly refresh check.", failure);
    });

    it("lets upgrade rescheduling continue after a status read failure", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const errorSpy = silenceConsole("error");
        const { refreshStatus } = createFakeRotationPorts();
        const failure = new Error("Redis unavailable");
        refreshStatus.read.mockRejectedValueOnce(failure);
        await logUpgradeStatus(refreshStatus);

        expect(errorSpy).toHaveBeenCalledExactlyOnceWith("Could not read the refresh status on upgrade.", failure);
    });
});
