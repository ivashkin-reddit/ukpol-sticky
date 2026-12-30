import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { REFRESH_CHECK_JOB_NAME, REFRESH_JOB_NAME, schedulerRefreshJobs } from "./schedulerRefreshJobs.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const RUN_AT = new Date("2026-04-22T00:00:00Z");
const EARLIER_RUN_AT = new Date("2026-04-21T12:00:00Z");
const CHECK_JOB = { id: "check-1", name: REFRESH_CHECK_JOB_NAME, data: undefined, cron: "43 * * * *" };

describe(schedulerRefreshJobs, (): void => {
    it(
        "lists pending refreshes with their thread configs, earliest first, ignoring other jobs",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { scheduler } = createFakeDevvitContext();
            scheduler.listJobs.mockResolvedValue([
                { id: "daily-1", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT },
                CHECK_JOB,
                { id: "other-1", name: "keep-me", data: undefined, runAt: EARLIER_RUN_AT },
                { id: "old-1", name: REFRESH_JOB_NAME, data: undefined, runAt: EARLIER_RUN_AT },
            ]);

            await expect(schedulerRefreshJobs(scheduler).pending()).resolves.toStrictEqual([
                { configName: undefined, runAt: EARLIER_RUN_AT },
                { configName: "daily-thread", runAt: RUN_AT },
            ]);
        },
    );

    it(
        "keeps a different delivery at the same time and ignores only the running task",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { scheduler } = createFakeDevvitContext();
            const current = { configName: "daily-thread", deliveryId: "first" };
            scheduler.listJobs.mockResolvedValue([
                { id: "one", name: REFRESH_JOB_NAME, data: current, runAt: RUN_AT },
                {
                    id: "two",
                    name: REFRESH_JOB_NAME,
                    data: { configName: "daily-thread", deliveryId: "second" },
                    runAt: RUN_AT,
                },
                {
                    id: "three",
                    name: REFRESH_JOB_NAME,
                    data: { configName: "weekly-thread", deliveryId: "first" },
                    runAt: EARLIER_RUN_AT,
                },
            ]);

            await expect(schedulerRefreshJobs(scheduler, current).pending()).resolves.toStrictEqual([
                { configName: "weekly-thread", runAt: EARLIER_RUN_AT },
                { configName: "daily-thread", runAt: RUN_AT },
            ]);
            await expect(schedulerRefreshJobs(scheduler).pending()).resolves.toHaveLength(3);
        },
    );

    it("keeps a tagged retry during an older named delivery", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { scheduler } = createFakeDevvitContext();
        const older = { configName: "" };
        scheduler.listJobs.mockResolvedValue([
            { id: "one", name: REFRESH_JOB_NAME, data: older, runAt: EARLIER_RUN_AT },
            { id: "two", name: REFRESH_JOB_NAME, data: { configName: "", deliveryId: "second" }, runAt: RUN_AT },
        ]);

        await expect(schedulerRefreshJobs(scheduler, older).pending()).resolves.toStrictEqual([
            { configName: "", runAt: RUN_AT },
        ]);
    });

    it(
        "reads a refresh whose data names no thread config as one from before the upgrade",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { scheduler } = createFakeDevvitContext();
            scheduler.listJobs.mockResolvedValue([
                { id: "odd-1", name: REFRESH_JOB_NAME, data: { configName: 42 }, runAt: RUN_AT },
            ]);

            await expect(schedulerRefreshJobs(scheduler).pending()).resolves.toStrictEqual([
                { configName: undefined, runAt: RUN_AT },
            ]);
        },
    );

    it(
        "replaces one thread config's refreshes by scheduling the new one first, leaving others' alone",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { scheduler } = createFakeDevvitContext();
            const runAt = new Date("2026-04-21T10:00:01Z");
            scheduler.runJob.mockResolvedValue("daily-new");
            scheduler.listJobs.mockResolvedValue([
                { id: "daily-old", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT },
                { id: "daily-new", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt },
                { id: "weekly-1", name: REFRESH_JOB_NAME, data: { configName: "weekly-thread" }, runAt: RUN_AT },
                { id: "old-1", name: REFRESH_JOB_NAME, data: undefined, runAt: RUN_AT },
                CHECK_JOB,
            ]);

            await schedulerRefreshJobs(scheduler).replaceFor("daily-thread", runAt);

            const deliveryId = scheduler.runJob.mock.lastCall?.[0].data?.["deliveryId"];

            expect(deliveryId).toHaveLength(36);
            expect(scheduler.runJob).toHaveBeenCalledExactlyOnceWith({
                name: "RefreshStickyPosts",
                runAt,
                data: { configName: "daily-thread", deliveryId },
            });
            expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("daily-old");
            expect(scheduler.runJob).toHaveBeenCalledBefore(scheduler.cancelJob);
        },
    );

    it("never cancels a concurrent delivery that appeared while registering", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { scheduler } = createFakeDevvitContext();
        const job = { id: "old", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT };
        scheduler.listJobs.mockResolvedValueOnce([job]).mockResolvedValue([{ ...job, id: "other-writer" }]);
        scheduler.runJob.mockResolvedValue("accepted");

        await schedulerRefreshJobs(scheduler).replaceFor("daily-thread", EARLIER_RUN_AT);

        expect(scheduler.listJobs).toHaveBeenCalledBefore(scheduler.runJob);
        expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("old");
    });

    it("cancels one thread config's refreshes only", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { scheduler } = createFakeDevvitContext();
        scheduler.listJobs.mockResolvedValue([
            { id: "daily-1", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT },
            { id: "weekly-1", name: REFRESH_JOB_NAME, data: { configName: "weekly-thread" }, runAt: RUN_AT },
            { id: "old-1", name: REFRESH_JOB_NAME, data: undefined, runAt: RUN_AT },
        ]);

        await schedulerRefreshJobs(scheduler).cancelFor("daily-thread");

        expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("daily-1");
    });

    it("cancels the refreshes from before the upgrade only", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { scheduler } = createFakeDevvitContext();
        scheduler.listJobs.mockResolvedValue([
            { id: "daily-1", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT },
            { id: "old-1", name: REFRESH_JOB_NAME, data: undefined, runAt: RUN_AT },
            { id: "other-1", name: "keep-me", data: undefined, runAt: RUN_AT },
            CHECK_JOB,
        ]);

        await schedulerRefreshJobs(scheduler).cancelUnassigned();

        expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("old-1");
    });

    it("tells whether the hourly refresh check is scheduled", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { scheduler } = createFakeDevvitContext();
        const refreshJobs = schedulerRefreshJobs(scheduler);
        scheduler.listJobs.mockResolvedValue([
            { id: "daily-1", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT },
        ]);
        const withoutCheck = await refreshJobs.hasHourlyCheck();
        scheduler.listJobs.mockResolvedValue([CHECK_JOB]);

        expect(withoutCheck).toBe(false);
        await expect(refreshJobs.hasHourlyCheck()).resolves.toBe(true);
    });

    it(
        "replaces the hourly refresh check with one at minute 43 of every hour, leaving other jobs alone",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { scheduler } = createFakeDevvitContext();
            scheduler.listJobs.mockResolvedValue([
                CHECK_JOB,
                { id: "daily-1", name: REFRESH_JOB_NAME, data: { configName: "daily-thread" }, runAt: RUN_AT },
            ]);

            await schedulerRefreshJobs(scheduler).startHourlyCheck();

            expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("check-1");
            expect(scheduler.runJob).toHaveBeenCalledExactlyOnceWith({ name: "RefreshCheck", cron: "43 * * * *" });
        },
    );

    it("keeps the hourly check when Devvit rejects its replacement", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { scheduler } = createFakeDevvitContext();
        scheduler.listJobs.mockResolvedValue([CHECK_JOB]);
        scheduler.runJob.mockRejectedValueOnce(new Error("scheduler unavailable"));

        await expect(schedulerRefreshJobs(scheduler).startHourlyCheck()).rejects.toThrow("scheduler unavailable");
        expect(scheduler.cancelJob).not.toHaveBeenCalled();
    });

    it("cancels only superseded IDs from the original listing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { scheduler } = createFakeDevvitContext();
        scheduler.listJobs
            .mockResolvedValueOnce([
                CHECK_JOB,
                { ...CHECK_JOB, id: "kept" },
                { ...CHECK_JOB, id: "backup", name: "WriteBackupPage" },
            ])
            .mockResolvedValue([{ ...CHECK_JOB, id: "concurrent" }]);
        scheduler.runJob.mockResolvedValueOnce("kept");
        await schedulerRefreshJobs(scheduler).startHourlyCheck();

        expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("check-1");
        expect(scheduler.runJob).toHaveBeenCalledBefore(scheduler.cancelJob);
    });

    it("leaves the replacement alone when cleanup fails", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { scheduler } = createFakeDevvitContext();
        scheduler.listJobs.mockResolvedValue([CHECK_JOB]);
        scheduler.runJob.mockResolvedValueOnce("new");
        scheduler.cancelJob.mockRejectedValueOnce(new Error("cleanup failed"));

        await expect(schedulerRefreshJobs(scheduler).startHourlyCheck()).rejects.toThrow("cleanup failed");
        expect(scheduler.cancelJob).toHaveBeenCalledExactlyOnceWith("check-1");
    });

    it("does nothing when the registration list cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { scheduler } = createFakeDevvitContext();
        scheduler.listJobs.mockRejectedValueOnce(new Error("list failed"));

        await expect(schedulerRefreshJobs(scheduler).startHourlyCheck()).rejects.toThrow("list failed");
        expect(scheduler.runJob).not.toHaveBeenCalled();
        expect(scheduler.cancelJob).not.toHaveBeenCalled();
    });
});
