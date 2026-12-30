import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { fingerprint } from "../src/configuration/index.js";
import type { ThreadConfig } from "../src/configuration/index.js";
import { endThenDelete } from "../src/rotation/index.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { readHarnessHighlights, writeHarnessHighlights } from "./support/harnessHighlights.js";
import {
    deleteBody,
    endNowBody,
    managedWorld,
    MANAGED_REGULAR_MT as REGULAR_MT,
    readChanges,
    rotateNowBody,
    storedThread as stored,
    threadFormBody,
} from "./support/harnessManagement.js";
import { readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { confirmStart } from "./support/preview.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { seedThreadConfigs } from "./support/storedThreadConfigs.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// The lifecycle forms on Devvit's harness: End now, Rotate now and End it first delivered to the real routes, run with
// the real adapters (and the harness's moderation stand-ins), read back through them. Devvit may deliver a form's
// submission twice, so each is delivered twice.

function actionsOf(changes: readonly unknown[]): readonly string[] {
    return changes.flatMap((change: unknown): string[] =>
        typeof change === "object" && change !== null && "action" in change && typeof change.action === "string"
            ? [change.action]
            : [],
    );
}

describe("end now on the harness", (): void => {
    devvitIt(
        "ends a thread once when delivered twice: its live post noted, unpinned and locked, the thread stored ended",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            await writeHarnessHighlights([{ postId: asPostId(postId) }]);
            const body = endNowBody(REGULAR_MT, postId, { confirm: "end", finalNote: "Thanks, all." });

            const first = await world.deliver("/internal/forms/end-now", body);
            const second = await world.deliver("/internal/forms/end-now", body);
            const { livePosts } = rotationPorts(world.context);

            expect([first.body, second.body]).toStrictEqual([
                { showToast: "Ended regular-mt: its live post is unpinned and locked." },
                { showToast: "Ended regular-mt." },
            ]);
            await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual({
                ...REGULAR_MT,
                enabled: false,
                ended: true,
                finalNote: "Thanks, all.",
            });
            await expect(readChanges(world.context, "thread").then(actionsOf)).resolves.toStrictEqual(["ended"]);
            await expect(
                Promise.all([readHarnessPostState(postId), readHarnessHighlights(), readHarnessComments(postId)]),
            ).resolves.toStrictEqual([
                { locked: true, distinguishedBy: undefined },
                [],
                [{ id: "t1_harness0001", postId, text: "Thanks, all.", distinguished: true, sticky: true }],
            ]);
            await expect(Promise.all([livePosts.get("regular-mt"), livePosts.endings()])).resolves.toStrictEqual([
                undefined,
                {},
            ]);
        },
    );

    devvitIt("keeps the thread when Keep is chosen, ending nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { world, postId } = await managedWorld([REGULAR_MT]);

        await world.deliver(
            "/internal/forms/end-now",
            endNowBody(REGULAR_MT, postId, { confirm: "keep", finalNote: "" }),
        );

        await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual(REGULAR_MT);
        await expect(readHarnessPostState(postId)).resolves.toStrictEqual({
            locked: false,
            distinguishedBy: undefined,
        });
    });
});

describe("rotate now on the harness", (): void => {
    devvitIt(
        "rotates a thread once when delivered twice, recording the rotation",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            await writeHarnessHighlights([{ postId: asPostId(postId) }]);
            const body = rotateNowBody(REGULAR_MT, postId, "rotate");

            const first = await world.deliver("/internal/forms/rotate-now", body);
            const second = await world.deliver("/internal/forms/rotate-now", body);
            const newPostId = await rotationPorts(world.context).livePosts.get("regular-mt");

            expect([first.body, second.body]).toStrictEqual([
                { showToast: 'Rotated regular-mt: its new live post "Weekly megathread" is up.' },
                { showToast: "regular-mt's live post changed since the form opened; nothing was rotated." },
            ]);
            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                title: "Weekly megathread",
                text: "Body",
                subredditName: "testsub",
            });
            await expect(readChanges(world.context, "rotation")).resolves.toHaveLength(1);
            await expect(readHarnessHighlights()).resolves.toStrictEqual([
                { postId: newPostId, highlightLabel: "MEGATHREAD" },
            ]);
        },
    );
});

describe("end it first on the harness", (): void => {
    devvitIt(
        "keeps a thread another moderator started again during End it first",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            const ports = rotationPorts(world.context);
            const ended = { ...REGULAR_MT, enabled: false, ended: true };
            const request = {
                configName: REGULAR_MT.name,
                fingerprint: fingerprint(REGULAR_MT),
                postId,
                moderator: "mod_user",
            };
            // A second form lands after the ending releases the lock, before the deletion commits.
            const unlock = async (name: string): Promise<void> => {
                await ports.threadLocks.unlock(name);
                await confirmStart(
                    world,
                    "/internal/forms/thread",
                    threadFormBody(ended, { then: ["save-start-again"] }),
                );
            };

            const outcome = await endThenDelete(request, { ...ports, threadLocks: { ...ports.threadLocks, unlock } });

            expect(outcome).toMatchObject({ kind: "unsaved", outcome: { kind: "conflict" } });
            await expect(stored(world.context, REGULAR_MT.name)).resolves.toStrictEqual(REGULAR_MT);
            await expect(readChanges(world.context, "thread").then(actionsOf)).resolves.not.toContain("deleted");
        },
    );

    devvitIt("ends a thread, then deletes it, once when delivered twice", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { world, postId } = await managedWorld([REGULAR_MT]);
        silenceConsole("warn");
        const body = deleteBody(REGULAR_MT, postId, "end-then-delete");

        const first = await world.deliver("/internal/forms/delete-thread", body);
        const second = await world.deliver("/internal/forms/delete-thread", body);

        expect(first.body).toStrictEqual({ showToast: "Ended and deleted regular-mt." });
        expect(second.body).toHaveProperty(["showForm", "name"], "threadsForm");
        // Both entries share the frozen clock's time, which the history scores them by, so it orders them by their
        // content: one each is the check.
        await expect(
            readChanges(world.context, "thread").then((changes): readonly string[] =>
                actionsOf(changes).toSorted((one: string, other: string): number => one.localeCompare(other)),
            ),
        ).resolves.toStrictEqual(["deleted", "ended"]);
        await expect(
            Promise.all([stored(world.context, "regular-mt"), readHarnessPostState(postId)]),
        ).resolves.toStrictEqual([undefined, { locked: true, distinguishedBy: undefined }]);
    });
});

describe("the thread form's lifecycle saves on the harness", (): void => {
    devvitIt("sets a sunset once when delivered twice", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { world } = await managedWorld([REGULAR_MT]);
        const body = threadFormBody(REGULAR_MT, { then: ["save-sunset"] });

        const first = await world.deliver("/internal/forms/thread", body);
        const second = await world.deliver("/internal/forms/thread", body);

        expect([first.body, second.body]).toStrictEqual([
            {
                showToast:
                    'Saved regular-mt: it ends at its next rotation instead of rotating. It has no final note; to add one, open it again and choose "Save, then open the text form (body, end note, final note)".',
            },
            { showToast: "Saved regular-mt." },
        ]);
        await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual({ ...REGULAR_MT, sunset: true });
        await expect(readChanges(world.context, "thread").then(actionsOf)).resolves.toStrictEqual(["sunsetSet"]);
    });

    devvitIt(
        "starts an ended thread again, and its refresh publishes a new live post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const ended: ThreadConfig = { ...REGULAR_MT, enabled: false, ended: true };
            const { world } = await managedWorld([ended]);
            await rotationPorts(world.context).livePosts.forget(["regular-mt"], []);

            const started = await confirmStart(
                world,
                "/internal/forms/thread",
                threadFormBody(ended, { then: ["save-start-again"] }),
            );
            await world.deliver("/internal/jobs/refresh", {
                name: "RefreshStickyPosts",
                data: { configName: "regular-mt" },
            });

            expect(started.body).toStrictEqual({
                showToast: "Started regular-mt again: its new live post appears in a few seconds.",
            });
            await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual(REGULAR_MT);
            await expect(rotationPorts(world.context).livePosts.get("regular-mt")).resolves.toMatch(/^t3_/v);
        },
    );
});

describe("the lifecycle's limits on the harness", (): void => {
    devvitIt(
        "refuses to start a thread again as an eleventh running, beside Then",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const ended: ThreadConfig = { ...REGULAR_MT, enabled: false, ended: true };
            const ten = Array.from({ length: 10 }, (_unused: unknown, index: number): ThreadConfig => ({
                ...REGULAR_MT,
                name: `t${String(index)}`,
                slot: null,
                sticky: false,
            }));
            const { world } = await managedWorld([ended, ...ten]);
            silenceConsole("warn");

            const refused = await world.deliver(
                "/internal/forms/thread",
                threadFormBody(ended, { then: ["save-start-again"] }),
            );

            // Then, the thread form's last field.
            expect(refused.body).toHaveProperty(
                ["showForm", "form", "fields", 9, "helpText"],
                "11 managed threads would run. At most 10 managed threads can run at once.",
            );
            await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual(ended);
        },
    );

    devvitIt(
        "refuses End now and Rotate now to a user who is not a moderator, changing nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeDate("2026-11-15T10:00:00Z");
            silenceConsole("warn");
            const world = createHarnessWorld(undefined, { username: "someone", moderator: false });
            await seedThreadConfigs([REGULAR_MT]);

            const answers = [
                await world.deliver(
                    "/internal/forms/end-now",
                    endNowBody(REGULAR_MT, null, { confirm: "end", finalNote: "" }),
                ),
                await world.deliver("/internal/forms/rotate-now", rotateNowBody(REGULAR_MT, "t3_live", "rotate")),
            ];

            expect(answers.map((answer): unknown => answer.body)).toStrictEqual([
                { showToast: "Only moderators of r/testsub can manage threads with Sticky Manager." },
                { showToast: "Only moderators of r/testsub can manage threads with Sticky Manager." },
            ]);
            await expect(stored(world.context, "regular-mt")).resolves.toStrictEqual(REGULAR_MT);
        },
    );
});
