import type { ThreadConfig } from "../../src/configuration/index.js";
import { unlabelled } from "./fakeHighlights.js";
import { createFakePost } from "./fakePosts.js";
import type { FakePost } from "./fakePosts.js";
import { createFakeRotationPorts } from "./fakeRotationPorts.js";
import type { FakeRotationPorts } from "./fakeRotationPorts.js";

// An ended one-off thread whose live post is still to be ended, for the ending's tests.

const AGE_LIMIT_HOURS = 48;
const LIVE_COMMENTS = 40;

export const BUDGET: ThreadConfig = {
    name: "budget",
    enabled: false,
    ended: true,
    title: "Budget day",
    frequency: "one-off",
    ageLimit: AGE_LIMIT_HOURS,
    body: "Budget discussion",
    finalNote: "This thread has ended.",
};

export interface EndingWorld {
    readonly fakes: FakeRotationPorts;
    readonly live: FakePost;
}

/** budget's live post t3_live, pinned in slot 2 behind t3_other, and stored as its live post. */
export function endingWorld(): EndingWorld {
    const live = createFakePost({
        id: "t3_live",
        body: "Budget discussion",
        createdAt: new Date("2026-12-06T10:00:00Z"),
        numberOfComments: LIVE_COMMENTS,
    });
    const fakes = createFakeRotationPorts([BUDGET], {}, unlabelled("t3_other", "t3_live"));
    fakes.livePosts.get.mockResolvedValue("t3_live");
    fakes.posts.get.mockResolvedValue(live.post);
    return { fakes, live };
}
