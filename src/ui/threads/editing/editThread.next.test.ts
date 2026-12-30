import { describe, expect, it, vi } from "vitest";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { settingsFieldFingerprints } from "../fields/threadMerge.js";
import { threadToken } from "../fields/threadTokens.js";
import { onThreadForm } from "./editThread.js";
import type { ThreadFormEvent } from "./editThread.js";

// What follows a thread form's save when Reddit cannot show the form its Then opens: the save stands, so the answer
// says so, rather than the route's "could not save that change".

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** What Reddit answered when it failed to read a live post during the 2026-12-14 playtest. */
const REDDIT_FAILURE = new Error("13 INTERNAL: grpc invocation failed with status 13; 500 Internal Server Error");
const SAVED = "Saved regular-mt: title. Its live post updates in a few seconds.";

/** regular-mt's thread form, its title changed, submitted with Then set to `then`. */
function submitted(then: string): ThreadFormEvent {
    return {
        thread: threadToken(fingerprint(REGULAR_MT), "regular-mt", settingsFieldFingerprints(REGULAR_MT)),
        title: "New title",
        frequency: "sundays",
        postTime: "16:00",
        maxComments: 500,
        ageLimit: undefined,
        pin: "1",
        lockOnRefresh: false,
        then,
    };
}

function storedNamed(configs: readonly ThreadConfig[] | undefined, configName: string): ThreadConfig | undefined {
    return configs?.find((config: ThreadConfig): boolean => config.name === configName);
}

describe("a thread form whose next form cannot open", (): void => {
    it.for<readonly [string, string]>([
        ["save-text", "the text form"],
        ["save-live-post-text", "the live post's text form"],
    ])(
        "saves, then says the change is saved when %s cannot open",
        TEST_OPTIONS,
        async ([then, form]): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const errorSpy = silenceConsole("error");
            const world = threadsWorld();
            world.rotation.posts.get.mockRejectedValue(REDDIT_FAILURE);

            await expect(onThreadForm(submitted(then), bindThreads(world.context))).resolves.toStrictEqual({
                showToast: `${SAVED} Sticky Manager could not open ${form}; open regular-mt again from Sticky Manager threads.`,
            });
            expect(storedNamed(world.configuration.storedConfigs(), "regular-mt")?.title).toBe("New title");
            expect(errorSpy.mock.calls).toStrictEqual([
                [
                    `Saved u/mod_user's change to thread config regular-mt, but could not open ${form}:`,
                    "unexpected failure",
                ],
            ]);
        },
    );

    it.for<readonly [string, string]>([
        ["save-text", "threadTextForm"],
        ["save-live-post-text", "livePostTextForm"],
    ])(
        "opens %s's form saying nothing changed, when nothing did",
        TEST_OPTIONS,
        async ([then, name]): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const world = threadsWorld();

            const form = shown(
                await onThreadForm({ ...submitted(then), title: REGULAR_MT.title }, bindThreads(world.context)),
            );

            expect(form.form).toBe(name);
            expect(form.description).toContain("Nothing to change.");
        },
    );

    it(
        "still fails a request whose save fails, so the route says nothing was saved",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const world = threadsWorld();
            world.configuration.threadConfigStore.begin.mockRejectedValue(REDDIT_FAILURE);

            await expect(onThreadForm(submitted("save-text"), bindThreads(world.context))).rejects.toBe(REDDIT_FAILURE);
            expect(storedNamed(world.configuration.storedConfigs(), "regular-mt")?.title).toBe(REGULAR_MT.title);
        },
    );
});
