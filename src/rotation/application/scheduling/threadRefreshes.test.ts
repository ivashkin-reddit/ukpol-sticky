import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { deferForHighlights, dropOwnText, forgetDeletedThreads, requestRefreshOf } from "./threadRefreshes.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const OWN_TEXT = { configName: "daily-thread", moderator: "mod_user", at: new Date("2026-11-15T09:00:00Z") };

describe(deferForHighlights, (): void => {
    const prefix = "Deferred thread config daily-thread: another action is changing the highlights.";

    it("names the accepted retry and its due time", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime("2026-11-15T10:00:00Z");
        const log = silenceConsole("log");
        const fakes = createFakeRotationPorts([DAILY_CONFIG]);

        await deferForHighlights("daily-thread", fakes.ports);

        expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(
            "daily-thread",
            new Date("2026-11-15T10:00:15Z"),
        );
        expect(log).toHaveBeenCalledExactlyOnceWith(`${prefix} Scheduled a refresh for 2026-11-15T10:00:15.000Z.`);
    });

    it("reports the actual time of an existing retry without moving it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime("2026-11-15T10:00:00Z");
        const log = silenceConsole("log");
        const fakes = createFakeRotationPorts([DAILY_CONFIG]);
        fakes.refreshJobs.pending.mockResolvedValue([
            { configName: "daily-thread", runAt: new Date("2026-11-15T10:00:07Z") },
        ]);

        await deferForHighlights("daily-thread", fakes.ports);

        expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledExactlyOnceWith(`${prefix} Kept the pending refresh at 2026-11-15T10:00:07.000Z.`);
    });

    it("does not claim a retry when a publication needs review", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeTime("2026-11-15T10:00:00Z");
        const log = silenceConsole("log");
        const fakes = createFakeRotationPorts([DAILY_CONFIG]);
        await fakes.journal.claim("daily-thread", {
            kind: "post",
            attempt: "one",
            started: Date.now(),
            version: "current",
            manual: false,
        });

        await deferForHighlights("daily-thread", fakes.ports);

        expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledExactlyOnceWith(
            `${prefix} No retry scheduled while a moderator needs to check a Reddit submission.`,
        );
    });
});

describe(requestRefreshOf, (): void => {
    it(
        "replaces the thread's pending refresh with one a second from now, and says why",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            freezeTime("2026-11-15T10:00:00Z");
            const logSpy = silenceConsole("log");
            const fakes = createFakeRotationPorts([DAILY_CONFIG]);

            await requestRefreshOf("daily-thread", "u/mod_user changed it", fakes.ports);

            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(
                "daily-thread",
                new Date("2026-11-15T10:00:01Z"),
            );
            expect(fakes.refreshStatus.recordNextRefresh).toHaveBeenCalledExactlyOnceWith("daily-thread", {
                at: new Date("2026-11-15T10:00:01Z"),
                reason: "requested",
            });
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "Requested a refresh of thread config daily-thread: u/mod_user changed it.",
            );
        },
    );
});

describe(dropOwnText, (): void => {
    it("forgets the own text of the thread's live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeRotationPorts([DAILY_CONFIG], {
            get: async (): Promise<string | undefined> => await Promise.resolve("t3_live"),
        });
        await fakes.livePosts.setOwnText("t3_live", OWN_TEXT);

        await dropOwnText("daily-thread", fakes.ports);

        expect(fakes.livePosts.forgetOwnText).toHaveBeenCalledExactlyOnceWith("t3_live");
        await expect(fakes.livePosts.getOwnText("t3_live")).resolves.toBeUndefined();
    });

    it("does nothing for a thread with no live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeRotationPorts([DAILY_CONFIG]);

        await dropOwnText("daily-thread", fakes.ports);

        expect(fakes.livePosts.forgetOwnText).not.toHaveBeenCalled();
    });
});

describe(forgetDeletedThreads, (): void => {
    it(
        "forgets each deleted thread under its lock, and logs those forgotten",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const fakes = createFakeRotationPorts();

            await forgetDeletedThreads(["gone"], fakes.ports);

            expect(fakes.threadLocks.tryLock).toHaveBeenCalledExactlyOnceWith("gone");
            expect(fakes.appliedThreadConfigs.forget).toHaveBeenCalledExactlyOnceWith(["gone"]);
            expect(logSpy).toHaveBeenCalledExactlyOnceWith("Forgot deleted thread config gone; it had no live post.");
        },
    );
});
