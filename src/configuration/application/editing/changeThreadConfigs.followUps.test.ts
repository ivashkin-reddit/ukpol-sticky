import { describe, expect, it, vi } from "vitest";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ThreadChange } from "../../domain/threadChange.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { ChangeRequest, Expectation } from "./changeThreadConfigs.js";
import { changeThreadConfigs } from "./changeThreadConfigs.js";

// What follows a saved change: refreshes, the backup page's write and the over-ten check, each logged if it fails.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const THREAD_A: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };
const EDIT: ThreadChange = { kind: "edit", configName: "a", settings: { enabled: true, title: "New", maxComments: 5 } };
const OPENED_ON_A: Expectation = { kind: "thread", configName: "a", fingerprint: fingerprint(THREAD_A) };

function request(change: ThreadChange, expected: Expectation): ChangeRequest {
    return { change, expected, moderator: "mod_user", dropOwnText: false };
}

describe("a saved change's follow-ups", (): void => {
    it(
        "ask for the backup page's write, which its job makes, so the answer never waits for the wiki",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });

            await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

            expect(fakes.backupWrites.request.mock.calls).toStrictEqual([[]]);
            expect(fakes.backupPage.write).not.toHaveBeenCalled();
        },
    );

    it("start at once, so one still under way holds up none of the others", TEST_OPTIONS, async (): Promise<void> => {
        expect.hasAssertions();

        const log = silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
        const { promise: refreshRequested, resolve: finishRefreshRequest } = Promise.withResolvers<undefined>();
        fakes.threadRefreshes.request.mockReturnValue(refreshRequested);

        const saving = changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);
        await vi.waitFor(
            (): void => {
                expect(fakes.backupWrites.request.mock.calls).toStrictEqual([[]]);
            },
            { timeout: 200 },
        );

        expect(fakes.unreadableAlert.release.mock.calls).toStrictEqual([[]]);
        expect(fakes.tooManyRunningAlert.release.mock.calls).toStrictEqual([[]]);

        expect(log.mock.calls.flat().join(" ")).not.toContain("requested its refresh");

        finishRefreshRequest(undefined);

        await expect(saving).resolves.toMatchObject({ kind: "saved" });
    });

    it("does not claim a rejected stop succeeded", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const log = silenceConsole("log");
        const errors = silenceConsole("error");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
        fakes.threadRefreshes.stop.mockRejectedValue(new Error("Cannot stop"));
        const outcome = await changeThreadConfigs(
            request(
                { kind: "edit", configName: "a", settings: { enabled: false, title: "A", maxComments: 5 } },
                OPENED_ON_A,
            ),
            fakes.ports,
        );

        expect(outcome.kind).toBe("saved");
        expect(errors).toHaveBeenCalledExactlyOnceWith(
            "Stopping the refreshes of paused thread config a failed after a saved change; the hourly refresh check recovers:",
            "unexpected failure",
        );
        expect(log.mock.calls.flat().join(" ")).not.toContain("stopped its refreshes");
    });

    it("leave the change saved when they fail, each failure logged", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const log = silenceConsole("log");
        const errorSpy = silenceConsole("error");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
        const unavailable = new Error("Scheduler unavailable");
        fakes.threadRefreshes.request.mockRejectedValue(unavailable);
        const noJob = new Error("Scheduler refused the job");
        fakes.backupWrites.request.mockRejectedValue(noJob);

        const outcome = await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

        expect(outcome.kind).toBe("saved");
        expect(log.mock.calls.flat().join(" ")).not.toContain("requested its refresh");
        expect(errorSpy).toHaveBeenCalledWith(
            "Requesting a refresh of thread config a failed after a saved change; the hourly refresh check recovers:",
            "unexpected failure",
        );
        expect(errorSpy).toHaveBeenCalledWith(
            "Requesting the backup page's write failed after a saved change; the hourly refresh check recovers:",
            "unexpected failure",
        );
    });

    it(
        "forget the live post's own text before requesting its refresh, when asked",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
            const text: ThreadChange = { kind: "editText", configName: "a", texts: { body: "New body" } };

            await changeThreadConfigs({ ...request(text, OPENED_ON_A), dropOwnText: true }, fakes.ports);

            expect(fakes.threadRefreshes.dropOwnText).toHaveBeenCalledExactlyOnceWith("a");
            expect(fakes.threadRefreshes.dropOwnText).toHaveBeenCalledBefore(fakes.threadRefreshes.request);
        },
    );

    it("stop a paused thread's refreshes and forget a deleted one", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A, { ...THREAD_A, name: "b" }] });
        const pause: ThreadChange = {
            kind: "edit",
            configName: "a",
            settings: { enabled: false, title: "A", maxComments: 5 },
        };

        await changeThreadConfigs(request(pause, OPENED_ON_A), fakes.ports);
        await changeThreadConfigs(
            request(
                { kind: "delete", configName: "b" },
                { kind: "thread", configName: "b", fingerprint: fingerprint({ ...THREAD_A, name: "b" }) },
            ),
            fakes.ports,
        );

        expect(fakes.threadRefreshes.stop).toHaveBeenCalledExactlyOnceWith("a");
        expect(fakes.threadRefreshes.forget).toHaveBeenCalledExactlyOnceWith(["b"]);
        expect(fakes.threadRefreshes.request).not.toHaveBeenCalled();
    });
});
