import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { readThreadConfigsText } from "../src/configuration/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { refreshThreadConfig, reconcileWrite } from "../src/rotation/index.js";
import { onAppInstall, onAppUpgrade, onCommentCreate, onRefreshCheck, onRefreshJob } from "../src/server/triggers.js";
import { listRefreshCheckCrons, listRefreshJobs, TEST_APP_SLUG, TEST_SUBREDDIT_ID } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { addHarnessComment } from "./support/harnessModeration.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

const OPTIONS = { timeout: 10000 };
const MONTH: ThreadConfig = {
    name: "monthly",
    enabled: true,
    frequency: "monthly",
    monthly: "31",
    postTime: "08:00",
    maxComments: 2,
    sticky: false,
    title: "A discussion",
    body: "Month",
};
function tenMonths(postTime: string, firstTime: string = postTime): readonly ThreadConfig[] {
    return Array.from({ length: 10 }, (_value: unknown, index: number): ThreadConfig => ({
        ...MONTH,
        postTime: index === 0 ? firstTime : postTime,
        name: `month-${String(index)}`,
        title: `Discussion ${String(index)}`,
    }));
}

async function installed(configs: readonly ThreadConfig[]): Promise<HarnessWorld> {
    freezeDate("2026-12-31T09:00:00Z");
    silenceConsole("log");
    silenceConsole("error");
    silenceConsole("warn");
    const world = createHarnessWorld(undefined);
    await onAppInstall({}, world.context);
    await seedThreadConfigs(configs);
    await onAppUpgrade({}, world.context);
    return world;
}

// Give only the failing request a scheduler that rejects its first replacement. All successful
// calls, including the retry, use the same in-memory queue as the other nine requests.
function rejectFirstJob({ scheduler }: HarnessWorld["context"]): HarnessWorld["context"]["scheduler"] {
    return {
        listJobs: scheduler.listJobs.bind(scheduler),
        cancelJob: scheduler.cancelJob.bind(scheduler),
        runJob: vi
            .fn<typeof scheduler.runJob>(scheduler.runJob.bind(scheduler))
            .mockRejectedValueOnce(new Error("queue unavailable")),
    };
}
async function schedule(): Promise<readonly string[]> {
    return (await listRefreshJobs())
        .map(
            ({
                data,
                runAt,
            }: Readonly<{ data?: Readonly<Record<string, unknown>> | undefined; runAt: Date }>): string =>
                `${String(data?.["configName"])} ${runAt.toISOString()}`,
        )
        .sort((first: string, second: string): number => first.localeCompare(second));
}

describe("combined private candidate", (): void => {
    devvitIt(
        "recovers one rejected replacement during ten rotations, duplicate cap events and hourly backup catch-up",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            // The first thread's 09:00 rotation is still in the future. Only the cap can replace it.
            const configs = tenMonths("08:43", "09:00");
            const { context, submitPost, wiki, createModInboxConversation } = await installed(configs);
            const deliver = async ({ name }: ThreadConfig): Promise<void> => {
                await onRefreshJob({ configName: name }, context);
            };
            await Promise.all(configs.map(deliver));
            const ports = rotationPorts(context);
            const before = await ports.livePosts.all();
            const id = before["month-0"] ?? "";
            vi.setSystemTime(new Date("2027-01-31T08:43:05Z"));
            await addHarnessComment(id, "First comment");
            await addHarnessComment(id, "Second comment");
            const event = { author: { name: "tester" }, post: { id, numComments: 2 } };
            const failed = { configName: "month-9" };
            const busy = { ...context, scheduler: rejectFirstJob(context) };
            const backup = "stickymgr/backup";

            await Promise.all([
                onRefreshCheck({}, context),
                onCommentCreate(event, context),
                onCommentCreate(event, context),
                ...configs.slice(1, 9).map(deliver),
                expect(onRefreshJob(failed, busy)).rejects.toThrow("queue unavailable"),
            ]);

            const after = await ports.livePosts.all();
            const next = configs.map(({ name }: ThreadConfig): string =>
                name === "month-0" ? "month-0 2027-01-31T09:00:05.000Z" : `${name} 2027-02-28T08:43:05.000Z`,
            );
            const revisions = [...wiki.revisions(backup)];

            expect({
                posts: new Set([...Object.values(before), ...Object.values(after)]).size,
                alerts: createModInboxConversation.mock.calls.map(
                    ([message]: readonly [Readonly<{ subject: string }>]): string => message.subject,
                ),
                jobs: await schedule(),
            }).toStrictEqual({
                posts: 20,
                alerts: ["Sticky Manager failed to refresh month-9"],
                jobs: [...next.slice(0, 9), "month-9 2027-01-31T08:58:10.000Z"],
            });
            // The first revision carries only the signature until the page is mod-only.
            expect({
                count: revisions.length,
                initial: revisions[0]?.content,
                settings: wiki.settings(backup),
                saved: readThreadConfigsText(revisions.at(-1)?.content ?? ""),
            }).toStrictEqual({
                count: 2,
                initial: "# Sticky Manager's backup of its thread configs.",
                settings: { permLevel: 2, listed: true },
                saved: { kind: "valid", configs },
            });

            vi.setSystemTime(new Date("2027-01-31T08:58:10Z"));
            await onRefreshJob(failed, context);
            await onCommentCreate(event, context);
            await onRefreshCheck({}, context);

            expect({
                live: await ports.livePosts.all(),
                jobs: await schedule(),
                backups: wiki.revisions(backup),
            }).toStrictEqual({ live: after, jobs: next, backups: revisions });
            expect(submitPost).toHaveBeenCalledTimes(20);
        },
    );

    devvitIt(
        "keeps ten independent schedules, repairs a lost cap and trims idle history through a 31-day interval",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const configs = tenMonths("08:00");
            const { context, submitPost } = await installed(configs);
            const deliver = async ({ name }: ThreadConfig): Promise<void> => {
                await onRefreshJob({ configName: name }, context);
            };
            await Promise.all(configs.map(deliver));
            const live = await rotationPorts(context).livePosts.all();

            expect(new Set(Object.values(live)).size).toBe(10);

            await redis.zAdd("ChangeHistory", { member: "expired", score: Date.now() });
            vi.setSystemTime(new Date("2027-01-31T07:43:00Z"));
            const key = `CommentCap:${String(live["month-0"])}`;
            await redis.del(key);
            await onRefreshCheck({}, context);

            expect({
                cap: await redis.get(key),
                history: await redis.zRange("ChangeHistory", 0, -1, { by: "rank" }),
            }).toStrictEqual({ cap: "2", history: [] });

            vi.setSystemTime(new Date("2027-01-31T08:00:05Z"));
            await Promise.all(configs.map(deliver));
            await Promise.all(configs.map(deliver));

            expect(submitPost).toHaveBeenCalledTimes(20);
            await expect(listRefreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
            expect(
                (await listRefreshJobs()).map(({ runAt }: Readonly<{ runAt: Date }>): string => runAt.toISOString()),
            ).toStrictEqual(Array.from({ length: 10 }, (): string => "2027-02-28T08:00:05.000Z"));
        },
    );

    devvitIt(
        "survives a lost result and process restart, then uses a single moderator-authorised retry",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { context, submitPost } = await installed([MONTH]);
            const ports = rotationPorts(context);
            submitPost.mockRejectedValueOnce(new Error("No acknowledgement"));

            await expect(refreshThreadConfig(MONTH.name, ports)).rejects.toThrow("No acknowledgement");

            const fresh = rotationPorts(context);
            const token = (await fresh.journal.read(MONTH.name))?.attempt ?? "";
            await onRefreshCheck({}, context);

            expect(submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: "testsub",
                title: MONTH.title,
                text: MONTH.body,
            });

            const decision = {
                id: undefined,
                token,
                moderator: "bob",
                appSlug: TEST_APP_SLUG,
                subredditId: TEST_SUBREDDIT_ID,
            };

            await expect(reconcileWrite(decision, fresh)).resolves.toBe("resolved");
            await expect(reconcileWrite(decision, rotationPorts(context))).resolves.toBe("refused");
            expect(submitPost).toHaveBeenCalledTimes(2);
        },
    );
});
