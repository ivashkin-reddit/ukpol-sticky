import { describe, expect, it, vi } from "vitest";
import { fieldNamed, optionValues } from "../../../../tests/support/formFields.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { LIVE_POST_ID, REGULAR_MT, shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
import type { ThreadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { textFieldFingerprints } from "../fields/threadMerge.js";
import { threadToken } from "../fields/threadTokens.js";
import { onTextForm } from "./editTexts.js";
import type { TextFormEvent } from "./editTexts.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** regular-mt's text form as submitted, with `fields`. */
function submitted(fields: Partial<TextFormEvent> = {}): TextFormEvent {
    return {
        thread: threadToken(fingerprint(REGULAR_MT), "regular-mt", textFieldFingerprints(REGULAR_MT)),
        body: "New body",
        endNote: undefined,
        finalNote: undefined,
        ownText: undefined,
        ...fields,
    };
}

/** A world whose live post has u/other_mod's own text. */
async function worldWithOwnText(): Promise<ThreadsWorld> {
    const world = threadsWorld({ liveBody: "Their text" });
    await world.rotation.livePosts.setOwnText(LIVE_POST_ID, {
        configName: "regular-mt",
        moderator: "other_mod",
        at: new Date("2026-11-14T10:02:00Z"),
    });
    return world;
}

/** regular-mt's body among the stored thread configs. */
function storedBody(configs: readonly ThreadConfig[] | undefined): string | undefined {
    return configs?.find((config: ThreadConfig): boolean => config.name === "regular-mt")?.body;
}

describe(onTextForm, (): void => {
    it("saves the body and refreshes the live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(onTextForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Saved regular-mt: body. Its live post updates in a few seconds.",
        });
        expect(storedBody(world.configuration.storedConfigs())).toBe("New body");
    });

    it(
        "asks whether a new body replaces the live post's own text before saving",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const world = await worldWithOwnText();

            const form = shown(await onTextForm(submitted(), bindThreads(world.context)));

            expect(form.description).toContain(
                "This live post has its own text: choose below whether the new body replaces it.",
            );
            expect(optionValues(form.fields, "ownText")).toStrictEqual(["replace", "keep"]);
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );

    it("drops the own text when the moderator chose to replace it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = await worldWithOwnText();

        await expect(onTextForm(submitted({ ownText: "replace" }), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Saved regular-mt: body. Its live post updates in a few seconds.",
        });
        expect(world.configuration.threadRefreshes.dropOwnText).toHaveBeenCalledExactlyOnceWith("regular-mt");
    });

    it("keeps the own text when the moderator chose to keep it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = await worldWithOwnText();

        await expect(onTextForm(submitted({ ownText: "keep" }), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Saved regular-mt: body. Its live post keeps its own text until it rotates.",
        });
        expect(world.configuration.threadRefreshes.dropOwnText).not.toHaveBeenCalled();
    });

    it("saves an end note without asking about own text, the body unchanged", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = await worldWithOwnText();

        await expect(
            onTextForm(
                submitted({ body: REGULAR_MT.body, endNote: "Continued in {{new post}}." }),
                bindThreads(world.context),
            ),
        ).resolves.toStrictEqual({ showToast: "Saved regular-mt: end note. Its live post updates in a few seconds." });
    });

    it("shows the form again for an empty body, saving nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();

        const form = shown(await onTextForm(submitted({ body: undefined }), bindThreads(world.context)));

        expect(fieldNamed(form.fields, "body")?.helpText).toBe("This can't be empty.");
        expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
    });

    it("shows the form again with a problem beside its text", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onTextForm(submitted({ body: "x".repeat(40_001) }), bindThreads(world.context)));

        expect(fieldNamed(form.fields, "body")?.helpText).toBe(
            "regular-mt: its body is longer than Reddit's limit of 40,000 characters.",
        );
    });

    it(
        "keeps the moderator's new body and another moderator's new end note when the form is shown again",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("warn");
            const theirs: ThreadConfig = { ...REGULAR_MT, endNote: "Their note" };
            const world = threadsWorld({ configuration: { storedConfigs: [theirs] } });

            const form = shown(await onTextForm(submitted({ body: "New body" }), bindThreads(world.context)));

            expect(fieldNamed(form.fields, "body")).toMatchObject({ defaultValue: "New body" });
            expect(fieldNamed(form.fields, "endNote")).toMatchObject({ defaultValue: "Their note" });
            expect(optionValues(form.fields, "thread")).toStrictEqual([
                threadToken(fingerprint(theirs), "regular-mt", textFieldFingerprints(theirs)),
            ]);
        },
    );
});
