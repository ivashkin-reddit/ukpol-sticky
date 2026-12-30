import { describe, expect, vi } from "vitest";
import type { Change } from "../src/changes/index.js";
import { rotationPorts } from "../src/composition/ports.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { rotateIfCapReached } from "../src/rotation/index.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import {
    endNowBody,
    managedWorld,
    MANAGED_REGULAR_MT as REGULAR_MT,
    readChanges,
    readStoredThreadConfigs,
    refreshJobsFor,
    rotateNowBody,
    storedThread as stored,
    threadFormBody,
} from "./support/harnessManagement.js";
import {
    addHarnessComment,
    failNextLock,
    readHarnessComments,
    readHarnessPostState,
} from "./support/harnessModeration.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { confirmStart } from "./support/preview.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// The endings Sticky Manager makes on its own, and an ending's recovery, on Devvit's harness through the real adapters.

const REFRESH_JOB = { name: "RefreshStickyPosts", data: { configName: "regular-mt" } };

/** The thread entries' moderators and reasons: undefined for a moderator's, and for Sticky Manager's own. */
function endingsOf(changes: readonly Change[]): readonly unknown[] {
    return changes.flatMap((change: Change): unknown[] =>
        change.kind === "thread" && change.action === "ended"
            ? [{ moderator: change.moderator, endedBecause: change.endedBecause }]
            : [],
    );
}

describe("endings Sticky Manager makes on its own, on the harness", (): void => {
    devvitIt("ends a one-off thread at its age limit, as Sticky Manager", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const oneOff: ThreadConfig = { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: 1 };
        const { world, postId } = await managedWorld([oneOff]);
        // The live post was published at 09:00: an hour and a minute ago, past its age limit.
        vi.setSystemTime(new Date("2026-11-15T10:01:00Z"));

        await world.deliver("/internal/jobs/refresh", REFRESH_JOB);

        // Stored in one form: its empty post time left out.
        await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual({
            name: "regular-mt",
            enabled: false,
            ended: true,
            title: "Weekly megathread",
            frequency: "one-off",
            ageLimit: 1,
            slot: 1,
            sticky: true,
            maxComments: 500,
            body: "Body",
        });
        await expect(readChanges(world.context, "thread").then(endingsOf)).resolves.toStrictEqual([
            { moderator: undefined, endedBecause: { kind: "ageLimit", hours: 1 } },
        ]);
        await expect(readHarnessPostState(postId)).resolves.toStrictEqual({ locked: true, distinguishedBy: undefined });
    });

    devvitIt("ends a one-off thread at its comment cap, from a comment", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const oneOff: ThreadConfig = { ...REGULAR_MT, frequency: "one-off", postTime: null, maxComments: 2 };
        const { world, postId } = await managedWorld([oneOff]);
        const ports = rotationPorts(world.context);
        await ports.livePosts.storeCommentCap(postId, 2);
        await addHarnessComment(postId, "First");
        await addHarnessComment(postId, "Second");

        await rotateIfCapReached({ postId, reportedComments: 0 }, ports);

        await expect(readChanges(world.context, "thread").then(endingsOf)).resolves.toStrictEqual([
            { moderator: undefined, endedBecause: { kind: "commentCap", commentCap: 2, sunset: false } },
        ]);
        await expect(readHarnessPostState(postId)).resolves.toStrictEqual({ locked: true, distinguishedBy: undefined });
    });

    devvitIt(
        "ends a sunset thread at its rotation time instead of rotating it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const sunset: ThreadConfig = { ...REGULAR_MT, frequency: "daily", postTime: "09:30", sunset: true };
            const { world } = await managedWorld([sunset]);
            // The live post was published at 09:00 on the 15th; it is due at 09:30 on the 16th.
            vi.setSystemTime(new Date("2026-11-16T10:00:00Z"));

            await world.deliver("/internal/jobs/refresh", REFRESH_JOB);

            await expect(readChanges(world.context, "thread").then(endingsOf)).resolves.toStrictEqual([
                { moderator: undefined, endedBecause: { kind: "rotationTime" } },
            ]);
            expect(world.submitPost).not.toHaveBeenCalled();
        },
    );
});

describe("an ending's recovery, on the harness", (): void => {
    devvitIt(
        "leaves one refresh to finish End now when a pin holds the lock",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            const { threadLocks } = rotationPorts(world.context);
            const body = endNowBody(REGULAR_MT, postId, { confirm: "end", finalNote: "" });
            await threadLocks.tryLock(REGULAR_MT.name);

            const first = await world.deliver("/internal/forms/end-now", body);
            await world.deliver("/internal/forms/end-now", body);
            const jobs = await refreshJobsFor(REGULAR_MT.name);
            await threadLocks.unlock(REGULAR_MT.name);

            expect(first.body).toStrictEqual({
                showToast: "Ended regular-mt; the next refresh finishes its live post.",
            });
            expect(jobs).toHaveLength(1);
            await expect(readHarnessPostState(postId)).resolves.toHaveProperty("locked", false);

            await world.deliver("/internal/jobs/refresh", REFRESH_JOB);

            await expect(readHarnessPostState(postId)).resolves.toHaveProperty("locked", true);
            await expect(refreshJobsFor(REGULAR_MT.name)).resolves.toHaveLength(0);
        },
    );

    devvitIt(
        "finishes an ending a failed lock interrupted, adding the final note once",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            silenceConsole("error");
            await failNextLock();

            const ended = await world.deliver(
                "/internal/forms/end-now",
                endNowBody(REGULAR_MT, postId, { confirm: "end", finalNote: "Thanks." }),
            );
            await world.deliver("/internal/jobs/refresh", REFRESH_JOB);

            expect(ended.body).toStrictEqual({
                showToast: "Ended regular-mt; the next refresh finishes its live post.",
            });
            await expect(readHarnessPostState(postId)).resolves.toStrictEqual({
                locked: true,
                distinguishedBy: undefined,
            });
            await expect(readHarnessComments(postId)).resolves.toStrictEqual([
                { id: "t1_harness0001", postId, text: "Thanks.", distinguished: true, sticky: true },
            ]);
            await expect(rotationPorts(world.context).livePosts.endings()).resolves.toStrictEqual({});
        },
    );

    devvitIt(
        "finishes the ending of a thread started again before Rotate now replaces its post, so the refresh keeps the new one",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            silenceConsole("error");
            await failNextLock();
            await world.deliver(
                "/internal/forms/end-now",
                endNowBody(REGULAR_MT, postId, { confirm: "end", finalNote: "Thanks." }),
            );
            const ended = await stored(world.context, "regular-mt");
            // Started again, with its refresh yet to run: postId is still its live post, and its ending still recorded.
            await confirmStart(
                world,
                "/internal/forms/thread",
                threadFormBody(ended ?? REGULAR_MT, { then: ["save-start-again"] }),
            );
            const started = await stored(world.context, "regular-mt");

            await world.deliver("/internal/forms/rotate-now", rotateNowBody(started ?? REGULAR_MT, postId, "rotate"));
            const replacement = await rotationPorts(world.context).livePosts.get("regular-mt");
            await world.deliver("/internal/jobs/refresh", REFRESH_JOB);

            await expect(readHarnessComments(postId)).resolves.toStrictEqual([
                { id: "t1_harness0001", postId, text: "Thanks.", distinguished: true, sticky: true },
            ]);
            await expect(readHarnessPostState(postId)).resolves.toHaveProperty("locked", true);
            await expect(rotationPorts(world.context).livePosts.endings()).resolves.toStrictEqual({});
            expect(replacement).not.toBe(postId);
            await expect(rotationPorts(world.context).livePosts.get("regular-mt")).resolves.toBe(replacement);
        },
    );

    devvitIt(
        "leaves an ended thread on the wiki at install, publishing nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeDate("2026-11-15T10:00:00Z");
            silenceConsole("log");
            const world = createHarnessWorld(undefined);
            const yaml = [
                "name: budget",
                "enabled: false",
                "ended: true",
                "title: Budget day",
                "maxComments: 500",
                "body: Budget",
            ];
            world.wiki.write("stickymgr/backup", yaml.join("\n"), { author: "ukpol-sticky", reason: "Backup" });

            await world.deliver("/internal/triggers/app-install", { type: "AppInstall" });

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([]);
            expect(world.submitPost).not.toHaveBeenCalled();
        },
    );
});
