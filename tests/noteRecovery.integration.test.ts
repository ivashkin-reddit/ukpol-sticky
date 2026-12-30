import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { fingerprint } from "../src/configuration/index.js";
import { endThreadNow, rotateThreadNow } from "../src/rotation/index.js";
import type { RotationPorts } from "../src/rotation/index.js";
import { onPostDelete } from "../src/server/triggers.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { deleteBody, managedWorld, MANAGED_REGULAR_MT, storedThread } from "./support/harnessManagement.js";
import { addHarnessComment, readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import { moderatorListing } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";
import { REFUSED, SAVED, THREADS, review, status } from "./support/writeReview.js";

// An accepted Reddit comment and the two writes recording it are separate operations. Throw at
// each boundary using only the first request's ports. Every subsequent request composes fresh ones.
const OPTIONS = { timeout: 5000 };
const TEXT = "Thanks for joining.";
const CONFIG = { ...MANAGED_REGULAR_MT, lockOnRefresh: true, endNote: TEXT, finalNote: TEXT };
const NAME = CONFIG.name;
const JOB = { name: "RefreshStickyPosts", data: { configName: NAME } };
const FAILURE = new Error("Interrupted after submitting the comment");
type Note = "endNote" | "finalNote";
const NOTES: readonly Note[] = ["endNote", "finalNote"];
type Step = "journal" | "record" | "clear";
type Session = Pick<HarnessWorld, "deliver" | "context">;

function interrupt(ports: RotationPorts, note: Note, step: Step): void {
    const { journal, livePosts } = ports;
    if (step === "journal") {
        const save = journal.store;
        vi.spyOn(journal, "store").mockImplementation(async (name, op): Promise<void> => {
            if (op.kind === note) {
                throw FAILURE;
            }
            await save(name, op);
        });
    } else if (step === "clear") {
        const { clear } = journal;
        vi.spyOn(journal, "clear").mockImplementation(async (name): Promise<void> => {
            if ((await journal.read(name))?.kind === note) {
                throw FAILURE;
            }
            await clear(name);
        });
    } else if (note === "finalNote") {
        const first = livePosts.saveEnding;
        vi.spyOn(livePosts, "saveEnding").mockImplementationOnce(first).mockRejectedValueOnce(FAILURE);
    } else {
        const first = livePosts.saveHandover;
        vi.spyOn(livePosts, "saveHandover").mockImplementationOnce(first).mockRejectedValueOnce(FAILURE);
    }
}

async function interrupted(
    note: Note,
    step: Step,
): Promise<Readonly<{ world: HarnessWorld; postId: string; noteId: string }>> {
    const { world, postId } = await managedWorld([CONFIG]);
    silenceConsole("error");
    silenceConsole("warn");
    const ports = rotationPorts(world.context);
    interrupt(ports, note, step);
    const request = { configName: NAME, moderator: "first_mod" };
    const result =
        note === "finalNote"
            ? await endThreadNow({ ...request, postId, finalNote: TEXT, fingerprint: fingerprint(CONFIG) }, ports)
            : await rotateThreadNow({ ...request, livePostId: postId }, ports);
    const [posted] = await readHarnessComments(postId);
    if (!("error" in result) || result.error !== FAILURE || posted === undefined) {
        throw new Error(`Expected an interrupted ${note} after Reddit accepted it, got ${result.kind}`);
    }
    return { world, postId, noteId: posted.id };
}

async function outcome({ context }: Session, postId: string): Promise<unknown> {
    const { journal, livePosts } = rotationPorts(context);
    return {
        pending: await journal.all(),
        handovers: await livePosts.handovers(),
        endings: await livePosts.endings(),
        locked: (await readHarnessPostState(postId)).locked,
        notes: await readHarnessComments(postId),
    };
}

describe("recovering a Reddit note after a restart", (): void => {
    devvitIt.for<readonly [Note, Step]>([
        ["endNote", "record"],
        ["endNote", "clear"],
        ["finalNote", "record"],
        ["finalNote", "clear"],
    ])("reuses a saved %s ID after interruption at %s", OPTIONS, async ([note, step]): Promise<void> => {
        expect.assertions(5);

        const { world, postId, noteId } = await interrupted(note, step);
        const first = rotationPorts(world.context);
        const held = await first.journal.read(NAME);

        expect(held).toMatchObject({ kind: note, result: noteId, parent: postId });
        await expect(status(world)).resolves.toContain("A post or note was recorded");

        const responses = await world.deliverTwice("/internal/jobs/refresh", JOB);

        expect(responses).toStrictEqual([200, 200]);
        await expect(outcome(world, postId)).resolves.toStrictEqual({
            pending: {},
            handovers: {},
            endings: {},
            locked: true,
            notes: [{ id: noteId, postId, text: TEXT, sticky: true, distinguished: true }],
        });
        expect(world.submitPost).toHaveBeenCalledTimes(note === "endNote" ? 1 : 0);
    });

    devvitIt(
        "refuses an old final note decision after the target is deleted and the name reused",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId, noteId } = await interrupted("finalNote", "journal");
            const values = await review(world, NAME);
            await onPostDelete({ postId }, world.context);
            await onPostDelete({ postId }, world.context);

            await expect(status(world)).resolves.not.toContain("Check Reddit before retrying");

            await world.deliver(
                "/internal/forms/delete-thread",
                deleteBody({ ...CONFIG, enabled: false, ended: true }, null, "delete"),
            );

            await expect(storedThread(world.context, NAME)).resolves.toBeUndefined();

            await world.deliver("/internal/forms/add-thread", {
                name: NAME,
                title: "New thread",
                body: "New body",
                frequency: ["comment-cap"],
                maxComments: 100,
                pin: ["none"],
                lockOnRefresh: false,
                start: ["paused"],
            });
            const before = await outcome(world, postId);
            const decision = await world.deliver(THREADS, { ...values, decision: ["attach"], resultId: noteId });
            const retry = await world.deliver(THREADS, { ...values, decision: ["retry"] });

            expect([decision.body, retry.body]).toStrictEqual([REFUSED, REFUSED]);
            await expect(storedThread(world.context, NAME)).resolves.toMatchObject({
                title: "New thread",
                enabled: false,
            });
            await expect(outcome(world, postId)).resolves.toStrictEqual(before);
        },
    );

    devvitIt.for<Note>(NOTES)(
        "lets a second moderator verify an uncertain %s only once",
        OPTIONS,
        async (note): Promise<void> => {
            expect.assertions(5);

            const { world, postId, noteId } = await interrupted(note, "journal");
            const other = await addHarnessComment(postId, TEXT);
            vi.setSystemTime(new Date("2026-11-15T10:15:00Z"));

            await expect(status(world)).resolves.toContain("Check Reddit before retrying");

            const moderators = vi
                .spyOn(world.context.reddit, "getModerators")
                .mockReturnValue(moderatorListing(["posts"]));
            const values = await review(world, NAME);
            const decision = { ...values, decision: ["attach"], resultId: noteId };
            moderators.mockReturnValue(moderatorListing(["wiki"]));
            const denied = await world.deliver(THREADS, decision);

            expect(denied.body).toStrictEqual({
                showToast: "Managing threads with Sticky Manager needs the Everything or Posts moderator permission.",
            });

            moderators.mockReturnValue(moderatorListing(["posts"]));
            const wrong = await world.deliver(THREADS, { ...decision, resultId: other.id });

            expect(wrong.body).toStrictEqual(REFUSED);

            const accepted = await world.deliver(THREADS, decision);
            const repeated = await world.deliver(THREADS, decision);

            expect([accepted.body, repeated.body]).toStrictEqual([SAVED, REFUSED]);
            await expect(outcome(world, postId)).resolves.toStrictEqual({
                pending: {},
                handovers: {},
                endings: {},
                locked: true,
                notes: [
                    { id: noteId, postId, text: TEXT, sticky: true, distinguished: true },
                    { id: other.id, postId, text: TEXT, sticky: false, distinguished: false },
                ],
            });
        },
    );
});
