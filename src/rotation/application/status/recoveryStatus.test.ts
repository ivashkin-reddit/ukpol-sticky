import { describe, expect, it } from "vitest";
import { createStoredRotationPorts } from "../../../../tests/support/storedLivePosts.js";
import { pendingReviews, threadsInProgress } from "./recoveryStatus.js";

describe("moderator recovery information", (): void => {
    it(
        "shows only unresolved attempts for review and includes known work in Pause all exactly once",
        { timeout: 1000 },
        async (): Promise<void> => {
            expect.assertions(2);

            const { fakes } = createStoredRotationPorts([], {});
            const { ports } = fakes;
            const op = {
                kind: "endNote",
                attempt: "first",
                parent: "t3_before",
                version: "private",
                manual: false,
                started: 500,
            } as const;
            await ports.journal.claim("news", op);
            await ports.journal.claim("daily", { ...op, attempt: "second", result: "t1_note" });
            await ports.livePosts.saveHandover("daily", { newPostId: "t3_next" });
            await ports.livePosts.saveEnding("event", { postId: "t3_event", finalNote: "" });

            await expect(pendingReviews(ports)).resolves.toStrictEqual([
                { name: "news", kind: "endNote", attempt: "first", parent: "t3_before", started: 500 },
            ]);
            await expect(threadsInProgress(ports)).resolves.toStrictEqual(["daily", "event", "news"]);
        },
    );
});
