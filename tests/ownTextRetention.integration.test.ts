import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { maintainHistory } from "../src/rotation/index.js";
import { onAppInstall, onPostDelete, onRefreshCheck } from "../src/server/triggers.js";
import { THREAD_ENTRY } from "./support/changeFixtures.js";
import { HARNESS_CONTEXT, submitPostAt } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { threadFormBody } from "./support/harnessManagement.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const WEEKLY = { name: "weekly", enabled: true, title: "Weekly", maxComments: 500, body: "Template" };
const OPTIONS = { timeout: 5000 };
const THEN = new Date("2026-11-30T08:00:00Z");
const CUTOFF = new Date("2026-12-30T08:00:00Z");
const LATER = new Date("2026-12-30T08:00:00.001Z");
const EDIT = { configName: "weekly", moderator: "former_editor", at: THEN };
const ANONYMOUS = { ...EDIT, moderator: "" };

interface EditedThread {
    readonly context: HarnessWorld["context"];
    readonly deliver: HarnessWorld["deliver"];
    readonly log: ReturnType<typeof silenceConsole>;
    readonly id: string;
    readonly ports: ReturnType<typeof rotationPorts>;
    readonly status: () => Promise<string>;
    readonly thread: () => Promise<string>;
}

async function editedThread(): Promise<EditedThread> {
    freezeDate(THEN.toISOString());
    const log = silenceConsole("log");
    const { context, deliver } = createHarnessWorld(undefined);
    await onAppInstall({}, context);
    await seedThreadConfigs([WEEKLY]);
    const ports = rotationPorts(context);
    const id = await submitPostAt(THEN.toISOString(), WEEKLY.title, "Custom text");
    await ports.livePosts.set("weekly", id);
    await ports.appliedThreadConfigs.record(WEEKLY);
    await ports.livePosts.setOwnText(id, EDIT);
    const thread = async (): Promise<string> =>
        JSON.stringify((await deliver("/internal/forms/threads", { open: ["thread:weekly"] })).body);
    const status = async (): Promise<string> =>
        JSON.stringify(
            (await deliver("/internal/menu/status", { location: "subreddit", targetId: "t5_testsub" })).body,
        );
    return { context, deliver, id, log, ports, status, thread };
}

describe("one-post edit retention in Redis", (): void => {
    devvitIt(
        "keeps the edit and time without showing a blank username after expiry",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { context, id, ports, thread } = await editedThread();
            vi.setSystemTime(LATER);
            await onRefreshCheck({}, context);

            await expect(thread()).resolves.toContain("has its own text (set 2026-11-30 08:00 UTC)");
            await expect(ports.livePosts.getOwnText(id)).resolves.toStrictEqual(ANONYMOUS);
            expect((await ports.posts.get(id)).body).toBe("Custom text");
        },
    );

    devvitIt("shows the editor in both forms at exactly 30 days", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { thread, status } = await editedThread();
        vi.setSystemTime(CUTOFF);

        await expect(thread()).resolves.toContain("u/former_editor");
        await expect(status()).resolves.toContain("u/former_editor");
    });

    devvitIt(
        "hides an expired editor in Status and Threads even when the thread lock delays cleanup",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { id, ports, thread, status } = await editedThread();
            vi.setSystemTime(LATER);
            await ports.threadLocks.tryLock("weekly");
            await maintainHistory(ports, LATER);

            await expect(thread()).resolves.toContain("has its own text (set 2026-11-30 08:00 UTC)");

            const report = await status();

            expect(report).toContain("Custom text set");
            expect(report).not.toContain("former_editor");
            await expect(ports.livePosts.getOwnText(id)).resolves.toStrictEqual(EDIT);

            await ports.threadLocks.unlock("weekly");
        },
    );

    devvitIt(
        "does not name an expired editor in a settings conflict before pruning",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { ports, deliver } = await editedThread();
            const change = { ...THREAD_ENTRY, ...EDIT };
            await ports.changeHistory.add(change);
            const stale = threadFormBody({ ...WEEKLY, title: "Earlier" }, { title: "Mine" });
            const conflict = async (): Promise<string> =>
                JSON.stringify((await deliver("/internal/forms/thread", stale)).body);
            vi.setSystemTime(CUTOFF);

            await expect(conflict()).resolves.toContain("u/former_editor");

            vi.setSystemTime(LATER);
            const form = await conflict();

            expect(form).toContain("Another moderator changed this thread");
            expect(form).not.toContain("former_editor");
            await expect(ports.changeHistory.all()).resolves.toStrictEqual([change]);
        },
    );

    devvitIt(
        "a refresh before hourly cleanup protects the edit without logging its expired editor",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { deliver, id, log, ports } = await editedThread();
            vi.setSystemTime(LATER);
            const result = await deliver("/internal/jobs/refresh", {
                name: "RefreshStickyPosts",
                data: { configName: "weekly" },
            });

            expect(result.status).toBe(200);
            expect(JSON.stringify(log.mock.calls)).not.toContain("former_editor");
            expect((await ports.posts.get(id)).body).toBe("Custom text");
            await expect(ports.livePosts.get("weekly")).resolves.toBe(id);
        },
    );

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
