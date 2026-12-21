import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { ThreadStatus } from "./threadStatus.js";
import { getThreadStatuses } from "./threadStatus.js";

// The status's order and facts for ended, sunset and one-off threads.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const RUNNING: ThreadConfig = { ...DAILY_CONFIG, name: "running", sunset: true };
const PAUSED: ThreadConfig = { ...DAILY_CONFIG, name: "paused", enabled: false };
const ENDED: ThreadConfig = { ...DAILY_CONFIG, name: "ended", enabled: false, ended: true };
const ONE_OFF: ThreadConfig = { ...DAILY_CONFIG, name: "one-off", frequency: "one-off", postTime: null, ageLimit: 48 };

function factsOf(status: ThreadStatus | undefined): readonly unknown[] {
    return status?.kind === "readable" ? [status.configName, status.lifecycle, status.sunset, status.oneOff] : [];
}

describe("getThreadStatuses and the lifecycle", (): void => {
    it(
        "lists running threads, then paused, then ended, each with its lifecycle",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const fakes = createFakeRotationPorts([ENDED, PAUSED, RUNNING, ONE_OFF]);

            const { threads } = await getThreadStatuses([ENDED, PAUSED, RUNNING, ONE_OFF], fakes.ports);

            expect(threads.map(factsOf)).toStrictEqual([
                ["running", "running", true, false],
                ["one-off", "running", false, true],
                ["paused", "paused", false, false],
                ["ended", "ended", false, false],
            ]);
        },
    );

    it(
        "finds an ended thread whose recorded ending is unfinished, with no refresh pending",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-04-21T10:00:00Z");
            const fakes = createFakeRotationPorts([ENDED]);
            fakes.livePosts.endings.mockResolvedValue({ ended: { postId: "t3_live", finalNote: "" } });

            const [status] = (await getThreadStatuses([ENDED], fakes.ports)).threads;

            expect(status?.kind === "readable" ? status.attention : undefined).toStrictEqual([
                { kind: "check", finding: { kind: "unfinished ending" } },
            ]);
        },
    );
});
