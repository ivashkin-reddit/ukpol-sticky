import { describe, expect, it, vi } from "vitest";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import { LONG_NAME, SUBJECT_LIMIT } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { createStoredRotationPorts } from "../../../../tests/support/storedLivePosts.js";
import type { ManagedPost } from "../../ports.js";
import { refreshThreadConfig } from "../rotation.js";
import { checkRefreshes } from "../scheduling/refreshCheck.js";
import { getThreadStatuses, needsAttention } from "../status/threadStatus.js";
import { guardPublication } from "./publicationWindow.js";

const config = { name: "rapid", enabled: true, title: "Title", body: "Body", maxComments: 1, sticky: false };
const at = (time: string): Date => new Date(`2026-12-21T${time}Z`);

describe("automatic publications", (): void => {
    it("keeps a hold alert within the subject budget", { timeout: 1000 }, async (): Promise<void> => {
        expect.assertions(3);

        const { fakes } = createStoredRotationPorts([config], {});
        const posts = ["first", "second", "third"].map((attempt: string): { attempt: string; started: number } => ({
            attempt,
            started: Date.now(),
        }));
        await fakes.journal.saveWindow(LONG_NAME, { held: false, posts });
        await guardPublication(LONG_NAME, fakes.ports);

        expect(
            fakes.notifyModerators.mock.calls.map(
                (call: readonly [Readonly<{ subject: string }>]): string => call[0].subject,
            ),
        ).toStrictEqual([`Sticky Manager held posts for ${LONG_NAME}`]);

        const subject = fakes.notifyModerators.mock.lastCall?.[0].subject;

        expect(subject).toContain(LONG_NAME);
        expect(subject?.length).toBeLessThanOrEqual(SUBJECT_LIMIT);
    });

    it(
        "holds the fourth automatic post until the first leaves the window and alerts once",
        { timeout: 1000 },
        async (): Promise<void> => {
            expect.assertions(4);

            freezeTime(at("12:00:00").toISOString());
            silenceConsole("log");
            const { fakes } = createStoredRotationPorts([config], {});
            let count = 0;
            const post = (id: string, comments: number): ManagedPost =>
                createFakePost({ id, createdAt: new Date(), numberOfComments: comments, body: "Body" }).post;
            fakes.posts.publish.mockImplementation(async (): Promise<ManagedPost> => {
                count += 1;
                return await Promise.resolve(post(`t3_${String(count)}`, 0));
            });
            fakes.posts.get.mockImplementation(
                async (id: string): Promise<ManagedPost> => await Promise.resolve(post(id, 1)),
            );
            const tick = async (time: string): Promise<void> => {
                vi.setSystemTime(at(time));
                await refreshThreadConfig(config.name, fakes.ports);
            };
            await tick("12:00:00");
            await tick("12:04:00");
            await tick("12:08:00");
            await tick("12:09:00");
            fakes.refreshJobs.pending.mockResolvedValue([{ configName: config.name, runAt: at("12:15:00") }]);
            await tick("12:14:59");

            expect(count).toBe(3);
            expect(
                fakes.notifyModerators.mock.calls.map(
                    (call: readonly [Readonly<{ subject: string }>]): string => call[0].subject,
                ),
            ).toStrictEqual(["Sticky Manager held posts for rapid"]);
            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(config.name, at("12:15:00"));

            vi.setSystemTime(at("12:15:00"));
            await refreshThreadConfig(config.name, fakes.ports);

            expect(count).toBe(4);
        },
    );

    it(
        "checks for a pause after claiming the intent but before contacting Reddit",
        { timeout: 1000 },
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const { fakes } = createStoredRotationPorts([config], {});
            fakes.threadConfigs.mockResolvedValueOnce([config]).mockResolvedValue([{ ...config, enabled: false }]);
            await refreshThreadConfig(config.name, fakes.ports);

            expect(fakes.posts.publish).not.toHaveBeenCalled();
            await expect(fakes.journal.read(config.name)).resolves.toBeUndefined();
        },
    );

    it(
        "checks the exact job for this thread and leaves a healthy hold alone",
        { timeout: 1000 },
        async (): Promise<void> => {
            expect.assertions(4);

            freezeTime(at("12:09:00").toISOString());
            silenceConsole("log");
            const { fakes } = createStoredRotationPorts([config], {});
            const posts = ["12:00:00", "12:04:00", "12:08:00"].map(
                (time: string): { attempt: string; started: number } => ({
                    attempt: time,
                    started: at(time).getTime(),
                }),
            );
            await fakes.journal.saveWindow(config.name, { posts, held: true });
            fakes.refreshJobs.pending.mockResolvedValue([
                { configName: "other", runAt: at("12:15:00") },
                { configName: config.name, runAt: at("12:14:00") },
            ]);
            const status = await getThreadStatuses([config], fakes.ports);

            expect(status.threads[0]).toMatchObject({ attention: [{ kind: "missingHold", until: at("12:15:00") }] });
            expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();

            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(config.name, at("12:15:00"));

            fakes.refreshJobs.replaceFor.mockClear();
            fakes.refreshJobs.pending.mockResolvedValue([{ configName: config.name, runAt: at("12:15:00") }]);
            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
        },
    );

    it(
        "restores a missing hold job even when the thread has only a cap",
        { timeout: 1000 },
        async (): Promise<void> => {
            expect.assertions(5);

            freezeTime(at("12:09:00").toISOString());
            silenceConsole("log");
            const { fakes } = createStoredRotationPorts([config], { rapid: "t3_live" });
            fakes.appliedThreadConfigs.matches.mockResolvedValue(true);
            const posts = ["12:00:00", "12:04:00", "12:08:00"].map(
                (time: string): { attempt: string; started: number } => ({
                    attempt: time,
                    started: at(time).getTime(),
                }),
            );
            await fakes.journal.saveWindow(config.name, { posts, held: true });
            fakes.posts.get.mockResolvedValue(
                createFakePost({ id: "t3_live", createdAt: at("12:08:00"), numberOfComments: 0, body: "Body" }).post,
            );
            fakes.livePosts.getCommentCap.mockResolvedValue(1);
            fakes.refreshJobs.pending.mockResolvedValue([]);
            const before = await getThreadStatuses([config], fakes.ports);

            expect(before.threads[0]).toMatchObject({
                kind: "readable",
                attention: [{ kind: "missingHold", until: at("12:15:00") }],
            });

            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor).toHaveBeenCalledExactlyOnceWith(config.name, at("12:15:00"));

            fakes.refreshJobs.pending.mockResolvedValue([{ configName: config.name, runAt: at("12:15:00") }]);
            const after = await getThreadStatuses([config], fakes.ports);

            expect(after.threads.map(needsAttention)).toStrictEqual([false]);

            vi.setSystemTime(at("12:43:00"));
            const expired = await getThreadStatuses([config], fakes.ports);

            expect(expired.threads[0]).toMatchObject({ attention: [{ kind: "expiredHold" }] });

            await checkRefreshes(fakes.ports);

            expect(fakes.refreshJobs.replaceFor).toHaveBeenLastCalledWith(config.name, at("12:43:01"));
        },
    );

    it(
        "alerts once for a crashed writer after its lock expires without resending",
        { timeout: 1000 },
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const { fakes } = createStoredRotationPorts([config], {});
            await fakes.journal.claim(config.name, {
                kind: "post",
                started: Date.now(),
                manual: false,
                version: "v1",
                attempt: "pending",
            });
            fakes.threadLocks.tryLock.mockResolvedValueOnce(false);
            await checkRefreshes(fakes.ports);

            expect(fakes.notifyModerators).not.toHaveBeenCalled();

            await checkRefreshes(fakes.ports);
            await checkRefreshes(fakes.ports);

            expect(fakes.threadFailureAlert(config.name).confirm).toHaveBeenCalledExactlyOnceWith();
            expect(fakes.refreshJobs.replaceFor).not.toHaveBeenCalled();
        },
    );
});
