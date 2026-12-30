import { describe, expect, it } from "vitest";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { thread } from "../../../../tests/support/threadChangeFixtures.js";
import { writesMade } from "../../../../tests/support/writes.js";
import { fingerprint } from "../../domain/fingerprint.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { getThreadConfigsStatus } from "./threadConfigsStatus.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const STORED = [thread("a"), thread("b", { enabled: false })];
const FAILED_AT = new Date("2026-11-15T10:02:00Z");

describe(getThreadConfigsStatus, (): void => {
    it(
        "shows the stored list, and a backup page holding it, writing nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const fakes = createFakeConfigurationPorts({
                storedConfigs: STORED,
                backupFingerprint: fingerprint(STORED),
            });

            await expect(getThreadConfigsStatus(fakes.ports)).resolves.toStrictEqual({
                list: { kind: "readable", configs: STORED },
                problems: [],
                backup: { kind: "current", savedAt: undefined },
            });
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );

    it(
        "shows a backup page behind the stored list, and when its write began failing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const fakes = createFakeConfigurationPorts({ storedConfigs: STORED, backupFingerprint: fingerprint([]) });
            await fakes.backupState.state.recordFailure(FAILED_AT);

            await expect(getThreadConfigsStatus(fakes.ports)).resolves.toMatchObject({
                backup: { kind: "behind", failedAt: FAILED_AT },
            });
        },
    );

    it("shows the problems the stored list holds", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const eleven = Array.from({ length: 11 }, (_unused: unknown, index: number): ThreadConfig =>
            thread(`t${String(index)}`),
        );
        const fakes = createFakeConfigurationPorts({ storedConfigs: eleven });

        await expect(getThreadConfigsStatus(fakes.ports)).resolves.toMatchObject({
            problems: [{ kind: "tooManyRunning", count: 11 }],
        });
    });

    it(
        "shows only when the backup was saved while the stored list cannot be read",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const fakes = createFakeConfigurationPorts({ unreadableList: "not JSON" });

            await expect(getThreadConfigsStatus(fakes.ports)).resolves.toStrictEqual({
                list: { kind: "unreadable", reason: "not JSON" },
                problems: [],
                backup: { kind: "saved", savedAt: undefined },
            });
        },
    );
});
