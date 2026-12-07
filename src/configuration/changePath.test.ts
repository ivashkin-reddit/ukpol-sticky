import { describe, expect, it } from "vitest";
import { THREAD_ENTRY } from "../../tests/support/changeFixtures.js";
import { freezeTime } from "../../tests/support/fakeClock.js";
import { createFakeConfigurationPorts } from "../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import type { ThreadEntry } from "../changes/index.js";
import { changeThreadConfigs } from "./changePath.js";
import type { ChangeRequest, Expectation } from "./changePath.js";
import { writeBackupPage } from "./domain/backupFormat.js";
import { fingerprint } from "./domain/fingerprint.js";
import type { ThreadChange } from "./domain/threadChange.js";
import type { ThreadConfig } from "./domain/threadConfig.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const THREAD_A: ThreadConfig = { name: "a", enabled: true, title: "A", maxComments: 5, body: "Body" };
const EDIT: ThreadChange = { kind: "edit", configName: "a", settings: { enabled: true, title: "New", maxComments: 5 } };
const OPENED_ON_A: Expectation = { kind: "thread", configName: "a", fingerprint: fingerprint(THREAD_A) };
const THEIR_ENTRY: ThreadEntry = {
    ...THREAD_ENTRY,
    moderator: "other_mod",
    configName: "a",
    fields: [{ field: "title", before: "A", after: "Theirs" }],
};

function request(change: ThreadChange, expected: Expectation): ChangeRequest {
    return { change, expected, moderator: "mod_user", dropOwnText: false };
}

describe(changeThreadConfigs, (): void => {
    it(
        "saves the list and its entry together, requests the thread's refresh and writes the backup",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            freezeTime("2026-11-15T10:05:00Z");
            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });

            const outcome = await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

            expect(outcome).toMatchObject({
                kind: "saved",
                entry: { kind: "thread", action: "changed", configName: "a" },
            });
            expect(fakes.storedConfigs()).toStrictEqual([{ ...THREAD_A, title: "New" }]);
            expect(fakes.changeHistory.add).toHaveBeenCalledExactlyOnceWith(
                outcome.kind === "saved" ? outcome.entry : undefined,
            );
            expect(fakes.threadRefreshes.request).toHaveBeenCalledExactlyOnceWith("a", "u/mod_user changed it");
            expect(fakes.backupPage.write).toHaveBeenCalledExactlyOnceWith(
                writeBackupPage([{ ...THREAD_A, title: "New" }], {
                    savedAt: new Date("2026-11-15T10:05:00Z"),
                    by: "u/mod_user",
                    what: "changed a (title)",
                }),
                "2026-11-15 10:05 UTC, u/mod_user: changed a (title)",
            );
        },
    );

    it("logs the saved change with what follows it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const logSpy = silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });

        await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

        expect(logSpy).toHaveBeenCalledWith("u/mod_user changed thread config a: title; requested its refresh.");
    });

    it("answers a conflict with the stored thread and who changed it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeConfigurationPorts({
            storedConfigs: [{ ...THREAD_A, title: "Theirs" }],
            changes: [THEIR_ENTRY],
        });

        await expect(changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports)).resolves.toStrictEqual({
            kind: "conflict",
            current: { ...THREAD_A, title: "Theirs" },
            lastChange: THEIR_ENTRY,
        });
        expect(fakes.threadConfigStore.abandon).toHaveBeenCalledExactlyOnceWith();
    });

    it(
        "answers a conflict when the thread was deleted since the form opened",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const fakes = createFakeConfigurationPorts({ storedConfigs: [] });

            await expect(changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports)).resolves.toStrictEqual({
                kind: "conflict",
                current: undefined,
                lastChange: undefined,
            });
        },
    );

    it.for<readonly [string, ThreadChange, Expectation, readonly ThreadConfig[]]>([
        ["an edit", EDIT, OPENED_ON_A, [{ ...THREAD_A, title: "New" }]],
        ["a delete", { kind: "delete", configName: "a" }, OPENED_ON_A, []],
        ["an add", { kind: "add", config: THREAD_A }, { kind: "none" }, [THREAD_A]],
    ])(
        "answers a repeated submission of %s as repeated, writing nothing",
        TEST_OPTIONS,
        async ([, change, expected, stored]): Promise<void> => {
            expect.assertions(2);

            const fakes = createFakeConfigurationPorts({ storedConfigs: stored });

            await expect(changeThreadConfigs(request(change, expected), fakes.ports)).resolves.toStrictEqual({
                kind: "repeated",
            });
            expect(fakes.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );

    it(
        "starts again after a transaction conflict, and answers busy after three",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const warnSpy = silenceConsole("warn");
            const once = createFakeConfigurationPorts({ storedConfigs: [THREAD_A], conflicts: 1 });
            const thrice = createFakeConfigurationPorts({ storedConfigs: [THREAD_A], conflicts: 3 });

            await expect(changeThreadConfigs(request(EDIT, OPENED_ON_A), once.ports)).resolves.toMatchObject({
                kind: "saved",
            });
            await expect(changeThreadConfigs(request(EDIT, OPENED_ON_A), thrice.ports)).resolves.toStrictEqual({
                kind: "busy",
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "Gave up u/mod_user's change after 3 attempts: other changes kept landing first.",
            );
        },
    );

    it(
        "refuses an edit over an unreadable list, and lets an import replace it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({ unreadableList: "not JSON" });
            const replace: ThreadChange = {
                kind: "replace",
                configs: [THREAD_A],
                source: "import",
                revisionId: undefined,
            };

            await expect(changeThreadConfigs(request(EDIT, { kind: "none" }), fakes.ports)).resolves.toStrictEqual({
                kind: "unreadable",
            });
            await expect(
                changeThreadConfigs(
                    request(replace, { kind: "list", fingerprint: fakes.listFingerprint() }),
                    fakes.ports,
                ),
            ).resolves.toMatchObject({ kind: "saved" });
        },
    );

    it(
        "lets go of the unreadable alert's latch once fresh thread configs are stored",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });

            await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

            expect(fakes.unreadableAlert.release).toHaveBeenCalledExactlyOnceWith();
        },
    );

    it.for<readonly [string, Expectation]>([
        ["the list changed since an import's summary", { kind: "list", fingerprint: "0000000000000000" }],
        ["a list was stored since a restore read the backup page", { kind: "absent" }],
    ])("answers stale when %s", TEST_OPTIONS, async ([, expected]): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
        const replace: ThreadChange = { kind: "replace", configs: [], source: "import", revisionId: undefined };

        await expect(changeThreadConfigs(request(replace, expected), fakes.ports)).resolves.toStrictEqual({
            kind: "stale",
        });
    });

    it("passes on the plan's refusal and its problems", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });

        await expect(
            changeThreadConfigs(
                request({ kind: "add", config: { ...THREAD_A, title: "Other" } }, { kind: "none" }),
                fakes.ports,
            ),
        ).resolves.toStrictEqual({
            kind: "refused",
            problems: [{ kind: "nameTaken", configName: "a" }],
        });
    });

    it("still answers saved when a follow-up fails, and logs it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const errorSpy = silenceConsole("error");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
        const unavailable = new Error("Scheduler unavailable");
        fakes.threadRefreshes.request.mockRejectedValue(unavailable);
        fakes.backupState.tryLock.mockRejectedValue(new Error("Redis unavailable"));

        const outcome = await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

        expect(outcome.kind).toBe("saved");
        expect(errorSpy).toHaveBeenCalledWith(
            "Requesting a refresh of thread config a failed after a saved change; the hourly refresh check recovers:",
            unavailable,
        );
    });

    it("forgets own text before requesting the refresh, when asked", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });
        const text: ThreadChange = { kind: "editText", configName: "a", texts: { body: "New body" } };

        await changeThreadConfigs({ ...request(text, OPENED_ON_A), dropOwnText: true }, fakes.ports);

        expect(fakes.threadRefreshes.dropOwnText).toHaveBeenCalledExactlyOnceWith("a");
        expect(fakes.threadRefreshes.dropOwnText).toHaveBeenCalledBefore(fakes.threadRefreshes.request);
    });

    it("stops a paused thread's refreshes and forgets a deleted one", TEST_OPTIONS, async (): Promise<void> => {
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
