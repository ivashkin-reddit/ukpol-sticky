import { describe, expect, it } from "vitest";
import { THREAD_ENTRY } from "../../../../tests/support/changeFixtures.js";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import type { ThreadEntry } from "../../../changes/index.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ThreadChange } from "../../domain/threadChange.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import type { ChangeRequest, Expectation } from "./changeThreadConfigs.js";
import { changeThreadConfigs } from "./changeThreadConfigs.js";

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
        "saves the list and its entry together, and requests the thread's refresh",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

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
        },
    );

    it("logs the saved change with what follows it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const logSpy = silenceConsole("log");
        const fakes = createFakeConfigurationPorts({ storedConfigs: [THREAD_A] });

        await changeThreadConfigs(request(EDIT, OPENED_ON_A), fakes.ports);

        expect(logSpy).toHaveBeenCalledWith("u/mod_user changed thread config a: title; refresh planned.");
    });

    it("answers a conflict with the stored thread and who changed it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime(THEIR_ENTRY.at.toISOString());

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
});
