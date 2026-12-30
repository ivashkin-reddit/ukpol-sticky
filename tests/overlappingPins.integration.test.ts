import type { ScheduledJob } from "@devvit/web/server";
import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { onAppInstall, onRefreshJob } from "../src/server/triggers.js";
import { listRefreshJobs, submitPostAt, TEST_SUBREDDIT_NAME } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { harnessPost, readHarnessHighlights, writeHarnessHighlights } from "./support/harnessHighlights.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const FIRST: ThreadConfig = {
    name: "first",
    enabled: true,
    title: "Morning",
    body: "First post",
    frequency: "daily",
    postTime: "08:00",
    slot: 1,
};
const SECOND: ThreadConfig = { ...FIRST, name: "second", title: "Second", body: "Second post", slot: 2 };
const BEFORE = "2026-12-29T08:00:05Z";
const DUE = "2026-12-30T08:00:05Z";

const TEST_OPTIONS = { timeout: 5000 };
async function firstJob(): Promise<ScheduledJob> {
    const [job] = await listRefreshJobs();
    if (job === undefined) {
        throw new Error("Missing scheduled refresh");
    }
    return job;
}

async function jobs(): Promise<string[]> {
    return (await listRefreshJobs())
        .map(
            (job: Readonly<{ runAt: Date; data: Readonly<Record<string, unknown>> | undefined }>): string =>
                `${String(job.data?.["configName"])} ${job.runAt.toISOString()}`,
        )
        .toSorted((left: string, right: string): number => left.localeCompare(right));
}

describe("two thread configs rotating into the same highlights", (): void => {
    devvitIt(
        "replaces an early running job with one distinct retry when highlights are busy",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            silenceConsole("log");
            freezeDate("2026-12-30T15:28:52.216Z");
            const world = createHarnessWorld(undefined);
            const { context } = world;
            await onAppInstall({}, context);
            await seedThreadConfigs([FIRST]);
            const ports = rotationPorts(context);
            await ports.refreshJobs.replaceFor(FIRST.name, new Date("2026-12-30T15:28:53.216Z"));
            const running = await firstJob();
            await context.redis.set("HighlightLock", "another transfer");
            vi.setSystemTime(new Date("2026-12-30T15:28:53.206Z"));
            const path = "/internal/jobs/refresh";
            const task = { name: running.name, data: running.data };

            await expect(world.deliverTwice(path, task)).resolves.toStrictEqual([200, 200]);

            const retry = await firstJob();

            expect({
                pending: await jobs(),
                distinctDelivery: retry.data?.["deliveryId"] !== running.data?.["deliveryId"],
            }).toStrictEqual({ pending: ["first 2026-12-30T15:29:08.206Z"], distinctDelivery: true });

            await context.redis.del("HighlightLock");
            vi.setSystemTime(retry.runAt);

            await expect(world.deliverTwice(path, { name: retry.name, data: retry.data })).resolves.toStrictEqual([
                200, 200,
            ]);
            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: TEST_SUBREDDIT_NAME,
                title: FIRST.title,
                text: FIRST.body,
            });
            await expect(jobs()).resolves.toStrictEqual(["first 2026-12-31T08:00:05.000Z"]);
        },
    );
    devvitIt(
        "defers only pin writers and shares one future retry across duplicate deliveries",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            silenceConsole("log");
            freezeDate(DUE);
            const world = createHarnessWorld(undefined);
            const { context } = world;
            await onAppInstall({}, context);
            const free: ThreadConfig = { ...SECOND, slot: null, sticky: false };
            await seedThreadConfigs([FIRST, free]);
            const ports = rotationPorts(context);
            await context.redis.set("HighlightLock", "another transfer");
            await onRefreshJob({ configName: FIRST.name }, context);
            const scheduled = await listRefreshJobs();
            await onRefreshJob({ configName: FIRST.name }, context);

            await expect(listRefreshJobs()).resolves.toStrictEqual(scheduled);

            await onRefreshJob({ configName: free.name }, context);

            await expect(ports.livePosts.get(FIRST.name)).resolves.toBeUndefined();
            await expect(ports.livePosts.get(free.name)).resolves.toBeDefined();
            await expect(context.redis.get("HighlightLock")).resolves.toBe("another transfer");
            await expect(jobs()).resolves.toStrictEqual([
                "first 2026-12-30T08:00:20.000Z",
                "second 2026-12-31T08:00:05.000Z",
            ]);
        },
    );
    devvitIt(
        "keeps both scheduled slots when a second job arrives after the first old pin is released",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            silenceConsole("log");
            freezeDate(BEFORE);
            const world = createHarnessWorld(undefined);
            const { context } = world;
            await onAppInstall({}, context);
            await seedThreadConfigs([FIRST, SECOND]);
            const ports = rotationPorts(context);
            const oldA = await submitPostAt(BEFORE, FIRST.title, FIRST.body);
            const oldB = await submitPostAt(BEFORE, SECOND.title, SECOND.body);
            const other = asPostId("t3_other");
            await ports.livePosts.set(FIRST.name, oldA);
            await ports.livePosts.set(SECOND.name, oldB);
            await ports.appliedThreadConfigs.record(FIRST);
            await ports.appliedThreadConfigs.record(SECOND);
            await writeHarnessHighlights([{ postId: asPostId(oldA) }, { postId: asPostId(oldB) }, { postId: other }]);
            vi.setSystemTime(new Date(DUE));
            vi.spyOn(context.reddit, "getPostById").mockImplementation(async (id): ReturnType<typeof harnessPost> => {
                const post = await harnessPost(id);
                if (id === oldA) {
                    const unpin = post.unhighlight;
                    vi.spyOn(post, "unhighlight").mockImplementationOnce(async (): Promise<void> => {
                        await unpin();
                        await onRefreshJob({ configName: SECOND.name }, context);
                    });
                }
                return post;
            });
            await onRefreshJob({ configName: FIRST.name }, context);

            await expect(ports.livePosts.get(SECOND.name)).resolves.toBe(oldB);
            await expect(jobs()).resolves.toStrictEqual([
                "first 2026-12-31T08:00:05.000Z",
                "second 2026-12-30T08:00:20.000Z",
            ]);

            vi.setSystemTime(new Date("2026-12-30T08:00:20Z"));
            await onRefreshJob({ configName: SECOND.name }, context);

            expect({
                published: world.submitPost.mock.calls.length,
                alerts: world.createModInboxConversation.mock.calls.length,
            }).toStrictEqual({ published: 2, alerts: 0 });

            const ids = await ports.livePosts.all();

            await expect(jobs()).resolves.toStrictEqual([
                "first 2026-12-31T08:00:05.000Z",
                "second 2026-12-31T08:00:05.000Z",
            ]);
            expect((await readHarnessHighlights()).map(({ postId }): string => postId)).toStrictEqual([
                ids["first"],
                ids["second"],
                other,
            ]);
        },
    );
});
