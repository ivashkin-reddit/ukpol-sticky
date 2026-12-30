import { describe, expect, it, vi } from "vitest";
import { previewToken } from "../../../../tests/support/preview.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { threadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { AddFormEvent } from "./addThread.js";
import { onAddForm } from "./addThread.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// The add form and the lifecycle: a one-off thread, with an age limit and a final note.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const BUDGET_DAY: AddFormEvent = {
    name: "budget",
    title: "Budget day",
    frequency: "one-off",
    postTime: undefined,
    maxComments: undefined,
    ageLimit: 48,
    pin: "none",
    lockOnRefresh: false,
    body: "Budget discussion",
    endNote: undefined,
    finalNote: "This thread has ended.",
    start: "running",
};

describe("onAddForm and one-off threads", (): void => {
    it(
        "adds a one-off thread with an age limit, no comment cap, and a final note",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            const world = threadsWorld();

            const review = previewToken(await onAddForm(BUDGET_DAY, bindThreads(world.context)));
            await onAddForm({ ...BUDGET_DAY, review }, bindThreads(world.context));

            expect(
                world.configuration.storedConfigs()?.find((config: ThreadConfig): boolean => config.name === "budget"),
            ).toStrictEqual({
                name: "budget",
                enabled: true,
                title: "Budget day",
                frequency: "one-off",
                ageLimit: 48,
                body: "Budget discussion",
                finalNote: "This thread has ended.",
            });
        },
    );
});
