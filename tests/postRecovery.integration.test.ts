import { T3 as asPostId } from "@devvit/web/shared";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { refreshThreadConfig, rotateThreadNow } from "../src/rotation/index.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { readHarnessHighlights } from "./support/harnessHighlights.js";
import { TEST_APP_SLUG, TEST_SUBREDDIT_ID, TEST_SUBREDDIT_NAME } from "./support/harnessIdentity.js";
import {
    deleteBody,
    managedWorld,
    MANAGED_REGULAR_MT,
    readStoredThreadConfigs,
    threadFormBody,
} from "./support/harnessManagement.js";
import { readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { REFUSED, SAVED, THREADS, review, status } from "./support/writeReview.js";

const CONFIG = { ...MANAGED_REGULAR_MT, lockOnRefresh: true, endNote: "Continue in {{new post}}." };
const NAME = CONFIG.name;
const OPTIONS = { timeout: 5000 };
const JOB = { name: "RefreshStickyPosts", data: { configName: NAME } };
const FAILURE = new Error("Lost persistence after Reddit accepted the post");
type Step = "journal" | "handover" | "clear";
type Session = Readonly<{ world: HarnessWorld; postId: string; replacement: string }>;

interface Seed {
    readonly id: ReturnType<typeof asPostId>;
    readonly title: string;
    readonly selftext: string;
    readonly author: string;
    readonly subredditId: string;
    readonly removed?: boolean;
    readonly createdUtc: number;
}
interface Fixture {
    readonly mocks: { readonly reddit: { readonly linksAndComments: { readonly addPost: (post: Seed) => unknown } } };
}
// WORKAROUND: Devvit's Submit mock hardcodes testuser and t5_test.
//   cause: its post identity differs from the app and installation in createDevvitTest().
//   blocked: Submit does not accept an app author.
//   fix: use the mock's returned post unchanged.
//   until: Submit uses the calling app and subreddit in the test context.
async function submittedPost(context: HarnessWorld["context"], id: string): Promise<Seed> {
    const post = await rotationPorts(context).posts.get(id);
    return {
        id: asPostId(id),
        title: post.title,
        selftext: post.body ?? "",
        author: TEST_APP_SLUG,
        subredditId: TEST_SUBREDDIT_ID,
        createdUtc: post.createdAt.getTime() / 1000,
    };
}
function requireId(id: string | undefined): string {
    if (id === undefined) {
        throw new Error("Expected an interrupted handover");
    }
    return id;
}
const OTHER = { ...CONFIG, name: "second", slot: 2 };
async function interrupted(step: Step, second = false): Promise<Session> {
    const { world, postId } = await managedWorld(second ? [CONFIG, OTHER] : [CONFIG]);
    silenceConsole("error");
    silenceConsole("warn");
    const ports = rotationPorts(world.context);
    const record = vi.spyOn(ports.journal, "store");
    if (step === "journal") {
        record.mockRejectedValueOnce(FAILURE);
    } else if (step === "handover") {
        vi.spyOn(ports.livePosts, "saveHandover").mockRejectedValueOnce(FAILURE);
    } else {
        vi.spyOn(ports.journal, "clear").mockRejectedValueOnce(FAILURE);
    }
    const result = await rotateThreadNow({ configName: NAME, livePostId: postId, moderator: "first_mod" }, ports);
    const replacement = record.mock.lastCall?.[1].result;
    if (result.kind !== "failed" || result.error !== FAILURE || replacement === undefined) {
        throw new Error(`Expected an interrupted rotation after Reddit accepted the post, got ${result.kind}`);
    }
    return { world, postId, replacement };
}

async function current(context: HarnessWorld["context"], postId: string): Promise<unknown> {
    const { journal, livePosts } = rotationPorts(context);
    return {
        live: await livePosts.get(NAME),
        journal: Object.keys(await journal.all()),
        handovers: Object.keys(await livePosts.handovers()),
        locked: (await readHarnessPostState(postId)).locked,
        notes: await readHarnessComments(postId),
        pins: await readHarnessHighlights(),
    };
}

describe("recovering a Reddit post after a restart", (): void => {
    devvitIt(
        "allows one retry after stopping between the intent and the Reddit call",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([CONFIG]);
            const ports = rotationPorts(world.context);
            const { claim } = ports.journal;
            silenceConsole("error");
            silenceConsole("warn");
            vi.spyOn(ports.journal, "claim").mockImplementationOnce(async (name, op): Promise<boolean> => {
                await claim(name, op);
                throw FAILURE;
            });
            const stopped = await rotateThreadNow(
                { configName: NAME, livePostId: postId, moderator: "first_mod" },
                ports,
            );
            await world.deliverTwice("/internal/jobs/refresh", JOB);

            expect(stopped).toMatchObject({ kind: "failed", error: FAILURE });
            expect(world.submitPost).not.toHaveBeenCalled();
            await expect(status(world)).resolves.toContain("Check Reddit before retrying");

            const values = await review(world, NAME);
            const retry = { ...values, decision: ["retry"] };
            const first = await world.deliver(THREADS, retry);
            const repeated = await world.deliver(THREADS, retry);

            expect([first.body, repeated.body]).toStrictEqual([SAVED, REFUSED]);
            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: TEST_SUBREDDIT_NAME,
                title: CONFIG.title,
                text: CONFIG.body,
            });
        },
    );

    devvitIt.for<Step>(["handover", "clear"])(
        "reuses the recorded replacement after losing the %s write",
        OPTIONS,
        async (step): Promise<void> => {
            expect.assertions(4);

            const { world, postId, replacement } = await interrupted(step);

            await expect(status(world)).resolves.toContain("A post or note was recorded");

            const responses = await world.deliverTwice("/internal/jobs/refresh", JOB);

            expect(responses).toStrictEqual([200, 200]);
            await expect(current(world.context, postId)).resolves.toMatchObject({
                live: replacement,
                journal: [],
                handovers: [],
                locked: true,
                notes: [{ sticky: true, distinguished: true }],
                pins: [{ postId: replacement }],
            });
            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: TEST_SUBREDDIT_NAME,
                title: CONFIG.title,
                text: CONFIG.body,
            });
        },
    );

    devvitIt(
        "refuses to take a second thread's saved replacement during its handover",
        OPTIONS,
        async ({ mocks }: Fixture): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await interrupted("journal", true);
            const ports = rotationPorts(world.context);
            vi.spyOn(ports.livePosts, "set").mockRejectedValueOnce(FAILURE);

            await expect(refreshThreadConfig(OTHER.name, ports)).rejects.toBe(FAILURE);

            const pending = await ports.journal.read(NAME);
            const reserved = requireId((await ports.livePosts.handovers())[OTHER.name]?.newPostId);
            mocks.reddit.linksAndComments.addPost(await submittedPost(world.context, reserved));
            const heldBefore = await ports.livePosts.handovers();
            const values = await review(world, NAME);
            const result = await world.deliver(THREADS, { ...values, decision: ["attach"], resultId: reserved });

            expect(result.body).toStrictEqual(REFUSED);
            expect([
                await ports.journal.read(NAME),
                await ports.livePosts.handovers(),
                await ports.livePosts.all(),
            ]).toStrictEqual([pending, heldBefore, { [NAME]: postId }]);

            await refreshThreadConfig(OTHER.name, rotationPorts(world.context));

            expect([
                await ports.journal.read(NAME),
                await ports.livePosts.handovers(),
                await ports.livePosts.all(),
            ]).toStrictEqual([pending, {}, { [NAME]: postId, [OTHER.name]: reserved }]);
            expect(world.submitPost).toHaveBeenCalledTimes(2);
        },
    );

    describe.for([
        { author: "reader" },
        { author: "[deleted]" },
        { subredditId: "t5_elsewhere" },
        { removed: true },
        { createdUtc: 1 },
        { selftext: "Same title, different body" },
    ] as const)("with mismatched metadata %j", (change): void => {
        devvitIt("keeps the original post on hold", OPTIONS, async ({ mocks }: Fixture): Promise<void> => {
            expect.assertions(4);

            const { world, postId, replacement } = await interrupted("journal");
            const values = await review(world, NAME);
            const held = await current(world.context, postId);
            mocks.reddit.linksAndComments.addPost({ ...(await submittedPost(world.context, replacement)), ...change });
            const answer = await world.deliver(THREADS, { ...values, decision: ["attach"], resultId: replacement });

            expect(answer.body).toStrictEqual(REFUSED);
            await expect(status(world)).resolves.toContain("Check Reddit before retrying");
            await expect(current(world.context, postId)).resolves.toStrictEqual(held);
            expect(world.submitPost).toHaveBeenCalledExactlyOnceWith({
                subredditName: TEST_SUBREDDIT_NAME,
                title: CONFIG.title,
                text: CONFIG.body,
            });
        });
    });

    devvitIt(
        "permits pausing but protects the pending post from deletion and stale recovery",
        OPTIONS,
        async ({ mocks }: Fixture): Promise<void> => {
            expect.assertions(5);

            const { world, postId, replacement } = await interrupted("journal");
            mocks.reddit.linksAndComments.addPost(await submittedPost(world.context, replacement));
            const values = await review(world, NAME);
            const decision = { ...values, decision: ["attach"], resultId: replacement };
            const deleted = await world.deliver("/internal/forms/delete-thread", deleteBody(CONFIG, postId, "delete"));
            await world.deliver("/internal/forms/thread", threadFormBody(CONFIG, { then: ["save-pause"] }));

            expect(JSON.stringify(deleted.body)).toContain("before changing or deleting it");
            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([
                { ...CONFIG, enabled: false },
            ]);
            await expect(status(world)).resolves.toContain("Check Reddit before retrying");

            vi.setSystemTime(new Date("2026-11-15T10:15:00Z"));
            const attached = await world.deliver(THREADS, decision);
            const repeated = await world.deliver(THREADS, decision);

            expect([attached.body, repeated.body]).toStrictEqual([SAVED, REFUSED]);
            expect({
                state: await current(world.context, postId),
                posts: world.submitPost.mock.calls.length,
                configs: await readStoredThreadConfigs(world.context),
            }).toMatchObject({
                posts: 1,
                configs: [{ enabled: false }],
                state: {
                    live: replacement,
                    locked: true,
                    journal: [],
                    handovers: [],
                    notes: [{ sticky: true }],
                    pins: [{ postId: replacement }],
                },
            });
        },
    );
});
