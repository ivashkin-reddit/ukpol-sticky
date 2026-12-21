import { describe, expect, it } from "vitest";
import { createFakePost } from "../../../tests/support/fakePosts.js";
import type { FakePost } from "../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import type { ThreadConfig } from "../../configuration/index.js";
import { refreshThreadConfig } from "./rotation.js";

// An ended thread's refresh: it ends the live post the thread still has, then its refreshes stop.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ENDED: ThreadConfig = { name: "wc-01", enabled: false, ended: true, title: "WC", maxComments: 2, body: "Body" };

function livePost(): FakePost {
    return createFakePost({
        id: "t3_live",
        body: "Body",
        createdAt: new Date("2026-12-08T08:05:00Z"),
        numberOfComments: 1,
    });
}

describe("refreshThreadConfig of an ended thread", (): void => {
    it("ends its live post, then stops its refreshes", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const fakes = createFakeRotationPorts([ENDED]);
        const live = livePost();
        fakes.livePosts.get.mockResolvedValueOnce("t3_live").mockResolvedValue(undefined);
        fakes.posts.get.mockResolvedValue(live.post);

        await refreshThreadConfig("wc-01", fakes.ports);

        expect(live.lock).toHaveBeenCalledExactlyOnceWith();
        expect(fakes.refreshJobs.cancelFor).toHaveBeenCalledExactlyOnceWith("wc-01");
        expect(logSpy).toHaveBeenCalledWith("Thread config wc-01 has ended, so no refresh of it is scheduled.");
    });

    it("schedules a retry, not a stop, when the ending fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        silenceConsole("error");
        const fakes = createFakeRotationPorts([ENDED]);
        const live = livePost();
        live.lock.mockRejectedValue(new Error("Reddit is down"));
        fakes.livePosts.get.mockResolvedValue("t3_live");
        fakes.posts.get.mockResolvedValue(live.post);
        fakes.refreshJobs.pending.mockResolvedValue([]);

        await expect(refreshThreadConfig("wc-01", fakes.ports)).rejects.toThrow("Reddit is down");
        expect(fakes.refreshJobs.replaceFor.mock.lastCall?.[0]).toBe("wc-01");
        expect(fakes.refreshJobs.cancelFor).not.toHaveBeenCalled();
    });

    it("still stops a paused thread's refreshes without refreshing it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const fakes = createFakeRotationPorts([{ ...ENDED, ended: null }]);

        await refreshThreadConfig("wc-01", fakes.ports);

        expect(fakes.refreshJobs.cancelFor).toHaveBeenCalledExactlyOnceWith("wc-01");
        expect(fakes.posts.get).not.toHaveBeenCalled();
    });
});
