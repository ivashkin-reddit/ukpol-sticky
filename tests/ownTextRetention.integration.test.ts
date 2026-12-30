import { redis } from "@devvit/web/server";
import { describe, expect } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { maintainHistory } from "../src/rotation/index.js";
import { onAppInstall, onPostDelete, onRefreshCheck } from "../src/server/triggers.js";
import { HARNESS_CONTEXT } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

const OPTIONS = { timeout: 5000 };
const THEN = new Date("2026-11-30T08:00:00Z");
const CUTOFF = new Date("2026-12-30T08:00:00Z");
const LATER = new Date("2026-12-30T08:00:00.001Z");
const EDIT = { configName: "weekly", moderator: "former_editor", at: THEN };
const ANONYMOUS = { ...EDIT, moderator: "" };

// A handover records its successor before retiring the old post. An interruption can leave an edit
// marker on a post no longer returned by the live mapping. The moderator name still has a deadline.
describe("one-post edit retention in Redis", (): void => {
    devvitIt(
        "expires both editor names during a stalled handover without losing edit protection",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const ports = rotationPorts(HARNESS_CONTEXT);
            const { livePosts } = ports;
            const handover = { oldPostId: "t3_old", newPostId: "t3_new" };
            await livePosts.set("weekly", "t3_old");
            await livePosts.setOwnText("t3_old", EDIT);
            await livePosts.saveHandover("weekly", handover);
            await livePosts.set("weekly", "t3_new");
            await livePosts.setOwnText("t3_new", EDIT);
            await maintainHistory(ports, CUTOFF);

            await expect(livePosts.getOwnText("t3_old")).resolves.toStrictEqual(EDIT);

            await maintainHistory(ports, LATER);

            await expect(livePosts.getOwnText("t3_old")).resolves.toStrictEqual(ANONYMOUS);
            await expect(livePosts.getOwnText("t3_new")).resolves.toStrictEqual(ANONYMOUS);
            await expect(livePosts.handovers()).resolves.toStrictEqual({ weekly: handover });
            await expect(livePosts.get("weekly")).resolves.toBe("t3_new");
        },
    );

    devvitIt(
        "removes a deleted post's detached edit marker without touching its successor",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const { livePosts } = rotationPorts(HARNESS_CONTEXT);
            await livePosts.setOwnText("t3_old", EDIT);
            await livePosts.set("weekly", "t3_new");
            await livePosts.setOwnText("t3_new", EDIT);
            await onPostDelete({ postId: "t3_old" }, HARNESS_CONTEXT);
            await onPostDelete({ postId: "t3_old" }, HARNESS_CONTEXT);

            await expect(redis.hGet("OwnText", "t3_old")).resolves.toBeUndefined();
            await expect(livePosts.getOwnText("t3_new")).resolves.toStrictEqual(EDIT);
            await expect(livePosts.get("weekly")).resolves.toBe("t3_new");
        },
    );

    devvitIt(
        "retries detached attribution on the next idle check after lock contention",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            freezeDate(LATER.toISOString());
            silenceConsole("log");
            const { context } = createHarnessWorld(undefined);
            await onAppInstall({}, context);
            const ports = rotationPorts(context);
            await ports.livePosts.setOwnText("t3_old", EDIT);
            await ports.threadLocks.tryLock("weekly");
            await maintainHistory(ports, LATER);

            await expect(ports.livePosts.getOwnText("t3_old")).resolves.toStrictEqual(EDIT);

            await ports.threadLocks.unlock("weekly");
            await onRefreshCheck({}, context);
            await onRefreshCheck({}, context);

            await expect(ports.livePosts.getOwnText("t3_old")).resolves.toStrictEqual(ANONYMOUS);
            await expect(redis.hGet("OwnText", "t3_old")).resolves.not.toContain("former_editor");
        },
    );
});
