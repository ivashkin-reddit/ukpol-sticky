import { describe, expect, it, vi } from "vitest";
import { DUE_THREAD_NAME as name, threadDueForRotation, STEP_FAILURE } from "../../../../tests/support/dueRotation.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { refreshThreadConfig } from "../rotation.js";
import { reconcileWrite } from "./reconcileWrite.js";

describe(reconcileWrite, (): void => {
    const OPTIONS = { timeout: 1000 };
    const owner = { appSlug: "ukpol-sticky", subredditId: "t5_testsub", moderator: "bob" };

    it("prevents sending when the write cannot be claimed", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const { fakes } = threadDueForRotation();
        vi.spyOn(fakes.journal, "claim").mockRejectedValueOnce(STEP_FAILURE);

        await expect(refreshThreadConfig(name, fakes.ports)).rejects.toBe(STEP_FAILURE);
        expect(fakes.posts.publish).not.toHaveBeenCalled();
    });

    it("attaches a verified result after losing its acknowledgement, once", OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        silenceConsole("log");
        const { fakes, published } = threadDueForRotation();
        vi.spyOn(fakes.journal, "store").mockRejectedValueOnce(STEP_FAILURE);

        await expect(refreshThreadConfig(name, fakes.ports)).rejects.toBe(STEP_FAILURE);

        const token = (await fakes.journal.read(name))?.attempt ?? "";
        const request = { token, id: "t3_new1", ...owner };

        await expect(reconcileWrite({ ...request, subredditId: "t5_elsewhere" }, fakes.ports)).resolves.toBe("refused");
        await expect(reconcileWrite(request, fakes.ports)).resolves.toBe("resolved");
        await expect(reconcileWrite(request, fakes.ports)).resolves.toBe("refused");
        expect([published.length, await fakes.journal.read(name)]).toStrictEqual([1, undefined]);
    });

    it("requires another decision after a second timeout", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        silenceConsole("log");
        const { fakes } = threadDueForRotation();
        fakes.posts.publish.mockRejectedValue(STEP_FAILURE);

        await expect(refreshThreadConfig(name, fakes.ports)).rejects.toBe(STEP_FAILURE);

        const token = (await fakes.journal.read(name))?.attempt ?? "";
        const request = { ...owner, token, id: undefined };

        await expect(reconcileWrite(request, fakes.ports)).rejects.toBe(STEP_FAILURE);
        await expect(reconcileWrite(request, fakes.ports)).resolves.toBe("refused");
        expect(fakes.posts.publish).toHaveBeenCalledTimes(2);
    });

    it("keeps an unreadable result on hold for a new review", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        silenceConsole("warn");
        const { fakes } = threadDueForRotation();
        fakes.posts.publish.mockRejectedValueOnce(STEP_FAILURE);

        await expect(refreshThreadConfig(name, fakes.ports)).rejects.toBe(STEP_FAILURE);

        const op = await fakes.journal.read(name);

        await expect(
            reconcileWrite({ token: op?.attempt ?? "", id: "t3_unknown", ...owner }, fakes.ports),
        ).resolves.toBe("refused");
        await expect(fakes.journal.read(name)).resolves.toStrictEqual(op);
    });

    it(
        "attaches only the verified top-level end note and finishes without resubmitting it",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            silenceConsole("log");
            const { fakes, oldPost } = threadDueForRotation();
            oldPost.addComment.mockRejectedValueOnce(STEP_FAILURE);

            await expect(refreshThreadConfig(name, fakes.ports)).rejects.toBe(STEP_FAILURE);

            const token = (await fakes.journal.read(name))?.attempt ?? "";
            const request = { token, id: oldPost.comment.id, ...owner };
            fakes.posts.getComment.mockResolvedValueOnce({ ...oldPost.comment, parentId: "t1_wrong" });

            await expect(reconcileWrite(request, fakes.ports)).resolves.toBe("refused");
            await expect(reconcileWrite(request, fakes.ports)).resolves.toBe("resolved");
            expect(oldPost.addComment).toHaveBeenCalledExactlyOnceWith({ text: "Moved on" });
            expect(oldPost.commentDistinguish).toHaveBeenCalledExactlyOnceWith(true);
        },
    );
});
