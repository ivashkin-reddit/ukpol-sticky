import { describe, expect } from "vitest";
import type { ThreadConfig } from "../src/configuration/index.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { readChanges, readStoredThreadConfigs, threadFormBody } from "./support/harnessManagement.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// The threads routes not delivered twice in management.integration.test.ts: each answers the same the second time,
// and changes stored state once.

const REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    maxComments: 500,
    body: "Body",
};

async function threadsWorld(): Promise<HarnessWorld> {
    freezeDate("2026-11-15T10:00:00Z");
    silenceConsole("log");
    const world = createHarnessWorld(undefined);
    await seedThreadConfigs([REGULAR_MT]);
    return world;
}

describe("the threads routes delivered twice", (): void => {
    devvitIt.for<readonly [string, string, Readonly<Record<string, unknown>>, string]>([
        ["the menu item", "/internal/menu/threads", { location: "subreddit", targetId: "t5_testsub" }, "threadsForm"],
        ["the threads form", "/internal/forms/threads", { open: ["thread:regular-mt"] }, "threadForm"],
        [
            "the import form",
            "/internal/forms/import",
            { source: ["paste"], yaml: "name: x\nenabled: false\ntitle: X\nmaxComments: 5\nbody: B" },
            "importSummaryForm",
        ],
    ])("answers %s the same each time, changing nothing", TEST_OPTIONS, async ([, path, body, form]): Promise<void> => {
        expect.assertions(3);

        const world = await threadsWorld();

        const first = await world.deliver(path, body);
        const second = await world.deliver(path, body);

        expect(first.body).toHaveProperty(["showForm", "name"], form);
        expect(second).toStrictEqual(first);
        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([REGULAR_MT]);
    });

    devvitIt("saves a text form once", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const world = await threadsWorld();
        const body = { thread: threadFormBody(REGULAR_MT)["thread"], body: "New body" };

        await expect(world.deliverTwice("/internal/forms/thread-text", body)).resolves.toStrictEqual([200, 200]);
        await expect(readStoredThreadConfigs(world.context)).resolves.toMatchObject([{ body: "New body" }]);
        await expect(readChanges(world.context, "thread")).resolves.toHaveLength(1);
    });

    devvitIt("refuses a user who is not a moderator, changing nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        freezeDate("2026-11-15T10:00:00Z");
        silenceConsole("warn");
        const world = createHarnessWorld(undefined, { username: "someone", moderator: false });
        await seedThreadConfigs([REGULAR_MT]);

        await expect(
            world.deliver("/internal/forms/thread", threadFormBody(REGULAR_MT, { title: "Theirs" })),
        ).resolves.toStrictEqual({
            status: 200,
            body: { showToast: "Only moderators of r/testsub can manage threads with Sticky Manager." },
        });
        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([REGULAR_MT]);
    });
});
