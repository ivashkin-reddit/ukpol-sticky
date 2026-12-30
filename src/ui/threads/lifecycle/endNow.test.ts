import { describe, expect, it, vi } from "vitest";
import { fieldNamed } from "../../../../tests/support/formFields.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import { endThreadNow } from "../../../rotation/index.js";
import type * as Rotation from "../../../rotation/index.js";
import type { EndNowOutcome } from "../../../rotation/views.js";
import { lifecycleToken } from "../fields/threadTokens.js";
import type { EndNowFormEvent } from "./endNow.js";
import { onEndNowForm } from "./endNow.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));
vi.mock(import("../../../rotation/index.js"), async (importOriginal): Promise<typeof Rotation> => ({
    ...(await importOriginal()),
    endThreadNow: vi.fn<typeof endThreadNow>(),
}));

// The End now form's submission: what each ending's outcome answers, and Keep.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FINGERPRINT = fingerprint(REGULAR_MT);

function submitted(fields: Partial<EndNowFormEvent> = {}): EndNowFormEvent {
    return {
        thread: lifecycleToken(FINGERPRINT, "regular-mt", "t3_live"),
        finalNote: "Thanks, all.",
        confirm: "end",
        ...fields,
    };
}

describe(onEndNowForm, (): void => {
    it("ends the thread with the form's final note, as the caller", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();
        vi.mocked(endThreadNow).mockResolvedValue({ kind: "ended", livePostEnded: true });

        await expect(onEndNowForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Ended regular-mt: its live post is unpinned and locked.",
        });
        expect(vi.mocked(endThreadNow).mock.lastCall?.[0]).toStrictEqual({
            configName: "regular-mt",
            fingerprint: FINGERPRINT,
            postId: "t3_live",
            finalNote: "Thanks, all.",
            moderator: "mod_user",
        });
    });

    it.for<readonly [string, EndNowOutcome, string]>([
        ["no live post to end", { kind: "ended", livePostEnded: false }, "Ended regular-mt."],
        [
            "the thread's lock held",
            { kind: "endingLater" },
            "Ended regular-mt; the next refresh finishes its live post.",
        ],
    ])("words an ending with %s", TEST_OPTIONS, async ([, outcome, toast]): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld();
        vi.mocked(endThreadNow).mockResolvedValue(outcome);

        await expect(onEndNowForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: toast,
        });
    });

    it("words and logs an ending whose live post failed to end", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const errorSpy = silenceConsole("error");
        const world = threadsWorld();
        const failure = new Error("Reddit is down");
        vi.mocked(endThreadNow).mockResolvedValue({ kind: "endingFailed", error: failure });

        await expect(onEndNowForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Ended regular-mt; the next refresh finishes its live post.",
        });
        expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user ended thread config regular-mt, but ending its live post failed; the next refresh finishes it:",
            "unexpected failure",
        );
    });

    it("sends an empty final note when the form left it empty", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld();
        vi.mocked(endThreadNow).mockResolvedValue({ kind: "ended", livePostEnded: true });

        await onEndNowForm(submitted({ finalNote: undefined }), bindThreads(world.context));

        expect(vi.mocked(endThreadNow).mock.lastCall?.[0].finalNote).toBe("");
    });

    it("shows the form again with a refused final note's problem beside it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("warn");
        const world = threadsWorld();
        const reason = "its final note has a {{new post}} link, but an ending has no new post";
        vi.mocked(endThreadNow).mockResolvedValue({
            kind: "unsaved",
            outcome: {
                kind: "refused",
                problems: [
                    {
                        kind: "config",
                        problem: { kind: "invalidValue", configName: "regular-mt", reason, field: "finalNote" },
                    },
                ],
            },
        });

        const form = shown(
            await onEndNowForm(submitted({ finalNote: "See {{new post}}" }), bindThreads(world.context)),
        );

        expect(form.form).toBe("endNowForm");
        expect(fieldNamed(form.fields, "finalNote")?.defaultValue).toBe("See {{new post}}");
    });

    it("keeps the thread as it is, ending nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const world = threadsWorld();

        await expect(onEndNowForm(submitted({ confirm: "keep" }), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Kept regular-mt.",
        });
        expect(endThreadNow).not.toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledExactlyOnceWith("u/mod_user chose to keep thread config regular-mt as it is.");
    });

    it("shows the form again for a choice it never offers", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onEndNowForm(submitted({ confirm: "explode" }), bindThreads(world.context)));

        expect(form.description).toContain("Some choices were not ones this form offers.");
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user's End now form for thread config regular-mt held no choice it offers.",
        );
    });

    it("shows the threads form for a form that names no thread", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onEndNowForm(submitted({ thread: "nonsense" }), bindThreads(world.context)));

        expect(form.description).toContain("Sticky Manager could not read that form.");
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith("u/mod_user submitted a threads form that names no thread.");
    });
});
