import { describe, expect, it } from "vitest";
import { findingPostsById } from "../../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG, dailyPost } from "../../../../tests/support/rotationFixtures.js";
import { findLivePostLink } from "./livePostLink.js";

// Opening a thread config's live post from the status.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(findLivePostLink, (): void => {
    it("gives the thread config's live post ID and permalink", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeRotationPorts([DAILY_CONFIG]);
        fakes.posts.get.mockImplementation(findingPostsById([dailyPost("t3_daily").post]));
        fakes.livePosts.get.mockResolvedValue("t3_daily");

        await expect(findLivePostLink("daily-thread", fakes.ports)).resolves.toStrictEqual({
            postId: "t3_daily",
            permalink: "/r/testsub/comments/daily/",
        });
    });

    it("gives nothing for a thread config with no live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeRotationPorts([DAILY_CONFIG]);

        await expect(findLivePostLink("daily-thread", fakes.ports)).resolves.toBeUndefined();
        expect(fakes.posts.get).not.toHaveBeenCalled();
    });
});
