import { describe, expect, vi } from "vitest";
import { fromBlocks, NEXT } from "./support/blocksUpgrade.js";
import { listRefreshCheckCrons, listRefreshJobs } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world.
const OPTIONS = { timeout: 5000 };
const UPGRADE = "/internal/triggers/app-upgrade";
const EVENT = { type: "AppUpgrade" };

describe("overlapping upgrades", (): void => {
    devvitIt(
        "keeps the weekly job when an upgrade is redelivered during registration",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world } = await fromBlocks();
            const { scheduler } = world.context;
            const list = scheduler.listJobs.bind(scheduler);
            const registrations = vi.spyOn(scheduler, "runJob");
            const nested: number[] = [];
            const delivery = { sent: false };
            vi.spyOn(scheduler, "listJobs").mockImplementation(async (): ReturnType<typeof list> => {
                const jobs = await list();
                const scheduled = jobs.some(
                    (job: Readonly<{ data?: Readonly<Record<string, unknown>> | undefined }>): boolean =>
                        job.data?.["configName"] === "weekly",
                );
                if (scheduled && !delivery.sent) {
                    delivery.sent = true;
                    nested.push((await world.deliver(UPGRADE, EVENT)).status);
                }
                return jobs;
            });

            const response = await world.deliver(UPGRADE, EVENT);

            expect([response.status, ...nested]).toStrictEqual([200, 200]);
            await expect(listRefreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
            expect(
                (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string => job.runAt.toISOString()),
            ).toStrictEqual([NEXT]);
            expect(world.submitPost).not.toHaveBeenCalled();
            expect(
                registrations.mock.calls.map(([job]: readonly [Readonly<{ name: string }>]): string => job.name),
            ).toStrictEqual(["RefreshCheck", "RefreshStickyPosts"]);
        },
    );

    devvitIt("allows redelivery after the hourly registration fails", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { world } = await fromBlocks();
        silenceConsole("error");
        vi.spyOn(world.context.scheduler, "runJob").mockRejectedValueOnce(new Error("rejected"));

        await expect(world.deliverTwice(UPGRADE, EVENT)).resolves.toStrictEqual([500, 200]);
        await expect(listRefreshCheckCrons()).resolves.toStrictEqual(["43 * * * *"]);
        expect(
            (await listRefreshJobs()).map((job: Readonly<{ runAt: Date }>): string => job.runAt.toISOString()),
        ).toStrictEqual([NEXT]);
    });
});
