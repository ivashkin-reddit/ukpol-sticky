import { describe, expect, it, vi } from "vitest";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import { endThenDelete } from "../../../rotation/index.js";
import type * as Rotation from "../../../rotation/index.js";
import { lifecycleToken } from "../fields/threadTokens.js";
import { onDeleteForm } from "./deleteThread.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));
vi.mock(import("../../../rotation/index.js"), async (importOriginal): Promise<typeof Rotation> => ({
    ...(await importOriginal()),
    endThenDelete: vi.fn<typeof endThenDelete>(),
}));

// The delete form's End it first: the thread ended, then deleted only once the ending is done.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FINGERPRINT = fingerprint(REGULAR_MT);
const END_FIRST = { thread: lifecycleToken(FINGERPRINT, "regular-mt", "t3_live"), confirm: "end-then-delete" };

describe("onDeleteForm's End it first", (): void => {
    it("ends the thread, then deletes it, as the caller", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();
        vi.mocked(endThenDelete).mockResolvedValue({ kind: "deleted" });

        await expect(onDeleteForm(END_FIRST, bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Ended and deleted regular-mt.",
        });
        expect(vi.mocked(endThenDelete).mock.lastCall?.[0]).toStrictEqual({
            configName: "regular-mt",
            fingerprint: FINGERPRINT,
            postId: "t3_live",
            moderator: "mod_user",
        });
    });

    it("says it did not delete a thread whose ending was left to a refresh", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld();
        vi.mocked(endThenDelete).mockResolvedValue({ kind: "notDeleted", ending: { kind: "endingLater" } });

        await expect(onDeleteForm(END_FIRST, bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Ended regular-mt, but did not delete it: delete it once its live post is finished.",
        });
    });

    it("says it did not delete a thread whose ending failed, and logs why", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const errorSpy = silenceConsole("error");
        const world = threadsWorld();
        const failure = new Error("Reddit is down");
        vi.mocked(endThenDelete).mockResolvedValue({
            kind: "notDeleted",
            ending: { kind: "endingFailed", error: failure },
        });

        await expect(onDeleteForm(END_FIRST, bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Ended regular-mt, but did not delete it: delete it once its live post is finished.",
        });
        expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user ended thread config regular-mt to delete it, but ending its live post failed; it was not deleted:",
            "unexpected failure",
        );
    });

    it("shows the thread form again after another moderator's change", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const world = threadsWorld();
        vi.mocked(endThenDelete).mockResolvedValue({
            kind: "unsaved",
            outcome: { kind: "conflict", current: REGULAR_MT, lastChange: undefined },
        });

        const form = shown(await onDeleteForm(END_FIRST, bindThreads(world.context)));

        expect(form.form).toBe("threadForm");
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user's ending and deletion of thread config regular-mt met a change made since its form opened; showed the form again.",
        );
    });
});
