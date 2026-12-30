import { describe, expect, it, vi } from "vitest";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import { rotateThreadNow } from "../../../rotation/index.js";
import type * as Rotation from "../../../rotation/index.js";
import type { RotateNowOutcome } from "../../../rotation/views.js";
import { livePostToken } from "../fields/threadTokens.js";
import type { RotateNowFormEvent } from "./rotateNow.js";
import { onRotateNowForm } from "./rotateNow.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));
vi.mock(import("../../../rotation/index.js"), async (importOriginal): Promise<typeof Rotation> => ({
    ...(await importOriginal()),
    rotateThreadNow: vi.fn<typeof rotateThreadNow>(),
}));

// The Rotate now form's submission: what each rotation's outcome answers, and Keep.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

function submitted(fields: Partial<RotateNowFormEvent> = {}): RotateNowFormEvent {
    return { livePost: livePostToken(fingerprint(REGULAR_MT), "t3_live", "regular-mt"), confirm: "rotate", ...fields };
}

describe(onRotateNowForm, (): void => {
    it("rotates the live post the form named, as the caller", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();
        vi.mocked(rotateThreadNow).mockResolvedValue({
            kind: "rotated",
            published: { id: "t3_new", title: "Weekly megathread 22 November" },
        });

        await expect(onRotateNowForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: 'Rotated regular-mt: its new live post "Weekly megathread 22 November" is up.',
        });
        expect(vi.mocked(rotateThreadNow).mock.lastCall?.[0]).toStrictEqual({
            configName: "regular-mt",
            livePostId: "t3_live",
            moderator: "mod_user",
        });
    });

    it.for<readonly [string, RotateNowOutcome, string]>([
        ["changed", { kind: "changed" }, "regular-mt's live post changed since the form opened; nothing was rotated."],
        [
            "busy",
            { kind: "busy" },
            "regular-mt or the highlights are changing. Nothing was rotated. Try again in a minute.",
        ],
        ["notRunning", { kind: "notRunning" }, "regular-mt is not running, so it cannot rotate now."],
    ])("words the outcome %s", TEST_OPTIONS, async ([, outcome, toast]): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        silenceConsole("warn");
        const world = threadsWorld();
        vi.mocked(rotateThreadNow).mockResolvedValue(outcome);

        await expect(onRotateNowForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: toast,
        });
    });

    it("words and logs a rotation that failed", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const errorSpy = silenceConsole("error");
        const world = threadsWorld();
        const failure = new Error("Reddit is down");
        vi.mocked(rotateThreadNow).mockResolvedValue({ kind: "failed", error: failure });

        await expect(onRotateNowForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Could not finish rotating regular-mt; the next refresh finishes it.",
        });
        expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user's Rotate now of thread config regular-mt failed; the next refresh finishes it:",
            "unexpected failure",
        );
    });

    it("keeps the live post, rotating nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const world = threadsWorld();

        await expect(
            onRotateNowForm(submitted({ confirm: "keep" }), bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast: "Kept regular-mt's live post.",
        });
        expect(rotateThreadNow).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user chose to keep thread config regular-mt's live post.",
        );
    });

    it("shows the form again for a choice it never offers", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onRotateNowForm(submitted({ confirm: "explode" }), bindThreads(world.context)));

        expect(form.form).toBe("rotateNowForm");
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user's Rotate now form for thread config regular-mt held no choice it offers.",
        );
    });

    it("shows the threads form for a form that names no live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onRotateNowForm(submitted({ livePost: "t3_live" }), bindThreads(world.context)));

        expect(form.description).toContain("Sticky Manager could not read that form.");
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user submitted a Rotate now form that names no live post.",
        );
    });
});
