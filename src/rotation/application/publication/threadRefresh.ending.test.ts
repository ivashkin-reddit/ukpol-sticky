import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { refreshThread } from "./lockedRefresh.js";

// A refresh that finds a sunset or one-off thread due ends it: it stores the thread as ended, as Sticky Manager's
// change, then ends the live post in the same pass.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const BUDGET: ThreadConfig = {
    name: "budget",
    enabled: true,
    title: "Budget day",
    frequency: "one-off",
    ageLimit: 48,
    maxComments: 500,
    body: "Budget discussion",
};

/** At 2026-12-08 10:00, budget's live post t3_live, created 50 hours before, with 3 comments. */
function dueWorld(config: ThreadConfig): FakeRotationPorts {
    freezeTime("2026-12-08T10:00:00Z");
    const fakes = createFakeRotationPorts([config]);
    const live = createFakePost({
        id: "t3_live",
        body: config.body,
        createdAt: new Date("2026-12-06T08:00:00Z"),
        numberOfComments: 3,
    });
    fakes.livePosts.get.mockResolvedValue("t3_live");
    fakes.posts.get.mockResolvedValue(live.post);
    return fakes;
}

describe("refreshThread's endings", (): void => {
    it(
        "stores a one-off thread past its age limit as ended, then ends its live post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const fakes = dueWorld(BUDGET);

            await expect(refreshThread(BUDGET, fakes.ports)).resolves.toBe("ended");
            expect(fakes.threadConfigChanges).toHaveBeenCalledExactlyOnceWith({
                change: {
                    kind: "end",
                    configName: "budget",
                    finalNote: "",
                    endedBecause: { kind: "ageLimit", hours: 48 },
                },
                expected: { kind: "thread", configName: "budget", fingerprint: fingerprint(BUDGET) },
                moderator: undefined,
                dropOwnText: false,
            });
            expect(logSpy).toHaveBeenCalledWith(
                "Ending thread config budget: live post t3_live, because its age limit of 48 hours passed.",
            );
        },
    );

    it("ends a sunset thread at its rotation time instead of rotating it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const sunset: ThreadConfig = { ...BUDGET, frequency: "daily", postTime: "09:00", ageLimit: null, sunset: true };
        const fakes = dueWorld(sunset);

        await expect(refreshThread(sunset, fakes.ports)).resolves.toBe("ended");
        expect(fakes.posts.publish).not.toHaveBeenCalled();
    });

    it(
        "leaves the ending to the refresh another moderator's change requested",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const fakes = dueWorld(BUDGET);
            fakes.threadConfigChanges.mockResolvedValue({
                kind: "conflict",
                current: undefined,
                lastChange: undefined,
            });

            await expect(refreshThread(BUDGET, fakes.ports)).resolves.toBe("unchanged");
            expect(fakes.livePosts.saveEnding).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledWith(
                "Left the ending of thread config budget to the refresh its latest change asked for: it changed since this refresh read it.",
            );
        },
    );

    it.for<readonly ["busy" | "unreadable"]>([["busy"], ["unreadable"]])(
        "fails, to be retried, when the change path answers %s",
        TEST_OPTIONS,
        async ([kind]): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            const fakes = dueWorld(BUDGET);
            fakes.threadConfigChanges.mockResolvedValue({ kind });

            await expect(refreshThread(BUDGET, fakes.ports)).rejects.toThrow(
                new Error(`Could not store thread config budget as ended: the change path answered ${kind}.`),
            );
        },
    );
});
