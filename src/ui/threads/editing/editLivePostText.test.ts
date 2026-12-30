import { describe, expect, it, vi } from "vitest";
import { fieldNamed, optionValues } from "../../../../tests/support/formFields.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { LIVE_POST_ID, shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import { livePostToken } from "../fields/threadTokens.js";
import { onLivePostTextForm } from "./editLivePostText.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** The live post token of regular-mt's live post, opened showing "Body". */
const OPENED = livePostToken(fingerprint("Body"), LIVE_POST_ID, "regular-mt");

describe(onLivePostTextForm, (): void => {
    it("sets the live post's own text and edits the post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(
            onLivePostTextForm({ livePost: OPENED, text: "Mine" }, bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast: "Set the text of regular-mt's live post. Refreshes keep it until the next rotation.",
        });
        expect(world.livePost.edit).toHaveBeenCalledExactlyOnceWith({ text: "Mine" });
        await expect(world.rotation.livePosts.getOwnText(LIVE_POST_ID)).resolves.toMatchObject({
            moderator: "mod_user",
        });
    });

    it("finds nothing to change in the text it opened with", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld();

        await expect(
            onLivePostTextForm({ livePost: OPENED, text: "Body" }, bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast: "Nothing to change.",
        });
    });

    it(
        "shows the form again with the moderator's text while the thread rotates",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const world = threadsWorld();
            world.rotation.threadLocks.tryLock.mockResolvedValue(false);

            const form = shown(
                await onLivePostTextForm({ livePost: OPENED, text: "Mine" }, bindThreads(world.context)),
            );

            expect(form.description).toContain("regular-mt is rotating. Save again in a moment.");
            expect(fieldNamed(form.fields, "text")?.defaultValue).toBe("Mine");
        },
    );

    it(
        "shows the form for the new live post, with the moderator's text, after a rotation",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const world = threadsWorld();
            const stale = livePostToken(fingerprint("Old"), "t3_old", "regular-mt");

            const form = shown(await onLivePostTextForm({ livePost: stale, text: "Mine" }, bindThreads(world.context)));

            expect(form.description).toContain("regular-mt's live post rotated since you opened this form.");
            expect(optionValues(form.fields, "livePost")).toStrictEqual([OPENED]);
            expect(fieldNamed(form.fields, "text")?.defaultValue).toBe("Mine");
        },
    );

    it("shows the form again when the post's text changed since it opened", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("warn");
        const world = threadsWorld({ liveBody: "Changed" });

        const form = shown(await onLivePostTextForm({ livePost: OPENED, text: "Mine" }, bindThreads(world.context)));

        expect(form.description).toContain("Another moderator changed this thread since you opened it.");
        expect(world.livePost.edit).not.toHaveBeenCalled();
    });

    it("shows the form again when Reddit refuses the edit", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("error");
        const world = threadsWorld();
        world.livePost.edit.mockRejectedValue(new Error("Reddit is down"));

        const form = shown(await onLivePostTextForm({ livePost: OPENED, text: "Mine" }, bindThreads(world.context)));

        expect(form.description).toContain("Reddit refused the edit. Try again.");
    });

    it.for<readonly [string, string | undefined, string]>([
        ["no text", undefined, "This can't be empty."],
        ["text longer than a post holds", "x".repeat(40_001), "This is 40,001 characters; at most 40,000 fit."],
    ])("shows the form again for %s, setting nothing", TEST_OPTIONS, async ([, text, help]): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();

        const form = shown(await onLivePostTextForm({ livePost: OPENED, text }, bindThreads(world.context)));

        expect(fieldNamed(form.fields, "text")?.helpText).toBe(help);
        expect(world.rotation.threadLocks.tryLock).not.toHaveBeenCalled();
    });

    it("shows the threads form when the form names no live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const world = threadsWorld();

        await expect(
            onLivePostTextForm({ livePost: "t3_live", text: "Mine" }, bindThreads(world.context)).then(shown),
        ).resolves.toMatchObject({ form: "threadsForm" });
    });
});
