import { redis, scheduler } from "@devvit/web/server";
import { vi } from "vitest";
import { submitPostAt } from "./devvitHarness.js";
import { freezeDate } from "./fakeClock.js";
import { harnessRevisionId } from "./harnessWiki.js";
import { createHarnessWorld } from "./harnessWorld.js";
import type { HarnessWorld } from "./harnessWorld.js";
import { silenceConsole } from "./silenceConsole.js";

// Pin the old wire format independently of Web's writers. Blocks 1.0.4 and 1.0.5 stored one
// applied list, one global status and one unnamed refresh, even for a single weekly discussion.
const WEEKLY_CAP = 500;
export const CONFIG = {
    name: "weekly",
    enabled: true,
    title: "Weekly discussion",
    frequency: "sundays",
    postTime: "02:00",
    sticky: true,
    maxComments: WEEKLY_CAP,
    body: "Welcome",
    endNote: "Continue in {{new post}}",
    lockOnRefresh: true,
};
export const PAGE = [
    "name: weekly",
    "enabled: true",
    "title: Weekly discussion",
    "frequency: sundays",
    'postTime: "02:00"',
    "sticky: true",
    "maxComments: 500",
    "body: Welcome",
    "endNote: Continue in {{new post}}",
    "lockOnRefresh: true",
].join("\n");
const LAST = "2027-01-03T02:00:05.000Z";
export const NEXT = "2027-01-10T02:00:05.000Z";
export const UPGRADE = "2027-01-05T12:00:00.000Z";

async function seedBlocksRecords(postId: string): Promise<void> {
    await redis.set("Configuration", JSON.stringify([CONFIG]));
    await redis.set("LastRevision", harnessRevisionId(1));
    await redis.set("AppliedThreadConfigs", JSON.stringify([CONFIG]));
    await redis.hSet("StickyPostStore", { weekly: postId });
    await redis.set(`CommentCap:${postId}`, "500");
    await redis.hSet("RefreshStatus", {
        lastRefreshAt: LAST,
        lastRefreshOutcome: "succeeded",
        lastCheckAt: "2027-01-05T11:43:00.000Z",
        nextRefreshAt: NEXT,
    });
}

export async function fromBlocks(): Promise<Readonly<{ world: HarnessWorld; postId: string }>> {
    freezeDate(LAST);
    silenceConsole("log");
    const world = createHarnessWorld(PAGE);
    const postId = await submitPostAt(LAST, CONFIG.title, CONFIG.body);
    vi.setSystemTime(new Date(UPGRADE));
    await seedBlocksRecords(postId);
    await scheduler.runJob({ name: "RefreshCheck", cron: "43 * * * *" });
    await scheduler.runJob({ name: "RefreshStickyPosts", runAt: new Date(NEXT) });
    return { world, postId };
}
