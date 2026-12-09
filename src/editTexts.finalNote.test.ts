import { describe, expect, it, vi } from "vitest";
import { silenceConsole } from "../tests/support/silenceConsole.js";
import { REGULAR_MT, threadsWorld } from "../tests/support/threadsWorld.js";
import type { configurationPorts, rotationPorts } from "./composition.js";
import type * as Composition from "./composition.js";
import { fingerprint } from "./configuration/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import { onTextForm } from "./editTexts.js";
import type { TextFormEvent } from "./editTexts.js";
import { textFieldFingerprints } from "./threadMerge.js";
import { threadToken } from "./threadTokens.js";

vi.mock(import("./composition.js"), (): Partial<typeof Composition> => ({
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// The text form's final note: saved with the texts, and kept by a save that leaves it as it was.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const WITH_NOTE: ThreadConfig = { ...REGULAR_MT, finalNote: "Thanks, all." };

/** `config`'s text form as submitted, with `fields`. */
function submittedFor(config: ThreadConfig, fields: Partial<TextFormEvent>): TextFormEvent {
    return {
        thread: threadToken(fingerprint(config), config.name, textFieldFingerprints(config)),
        body: config.body,
        endNote: undefined,
        finalNote: config.finalNote ?? undefined,
        ownText: undefined,
        ...fields,
    };
}

describe("onTextForm and the final note", (): void => {
    it(
        "saves the final note with the texts, and names it among the saved fields",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const world = threadsWorld();

            await expect(
                onTextForm(submittedFor(REGULAR_MT, { finalNote: "Thanks." }), world.context),
            ).resolves.toStrictEqual({
                showToast: "Saved regular-mt: final note. Its live post updates in a few seconds.",
            });
            expect(world.configuration.storedConfigs()?.[0]?.finalNote).toBe("Thanks.");
        },
    );

    it("keeps the final note through a save of the body", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = threadsWorld({ configuration: { storedConfigs: [WITH_NOTE] } });

        await onTextForm(submittedFor(WITH_NOTE, { body: "New body" }), world.context);

        expect(world.configuration.storedConfigs()?.[0]).toStrictEqual({ ...WITH_NOTE, body: "New body" });
    });
});
