import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { refreshThreadConfig, reconcileWrite } from "../src/rotation/index.js";
import { onAppInstall, onAppUpgrade, onRefreshCheck, onRefreshJob } from "../src/server/triggers.js";
import { listRefreshCheckCrons, listRefreshJobs, TEST_APP_SLUG, TEST_SUBREDDIT_ID } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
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

describe("combined private candidate", (): void => {
    devvitIt(
        "keeps ten independent schedules, repairs a lost cap and trims idle history through a 31-day interval",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const configs = Array.from({ length: 10 }, (_value: unknown, index: number): ThreadConfig => ({
                ...MONTH,
                name: `month-${String(index)}`,
                title: `Discussion ${String(index)}`,
            }));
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
