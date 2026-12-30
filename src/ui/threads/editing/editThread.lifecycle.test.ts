import { describe, expect, it, vi } from "vitest";
import { fieldNamed } from "../../../../tests/support/formFields.js";
import { previewToken } from "../../../../tests/support/preview.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld, WC_01 } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { settingsFieldFingerprints } from "../fields/threadMerge.js";
import { NOT_OFFERED_NOTICE } from "../fields/threadText.js";
import { threadToken } from "../fields/threadTokens.js";
import type { ThreadFormEvent } from "./editThread.js";
import { onThreadForm } from "./editThread.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// The thread form's saves and the lifecycle: what Then does not change stays as stored.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SUNSET_MT: ThreadConfig = { ...REGULAR_MT, sunset: true };

/** `config`'s thread form as submitted unchanged, but for `fields`. */
function submittedFor(config: ThreadConfig, fields: Partial<ThreadFormEvent>): ThreadFormEvent {
    return {
        thread: threadToken(fingerprint(config), config.name, settingsFieldFingerprints(config)),
        title: config.title,
        frequency: "sundays",
        postTime: "16:00",
        maxComments: 500,
        ageLimit: undefined,
        pin: "1",
        lockOnRefresh: false,
        then: "save",
        ...fields,
    };
}

describe("onThreadForm and the lifecycle", (): void => {
    it("keeps a thread's sunset when its settings are saved", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = threadsWorld({ configuration: { storedConfigs: [SUNSET_MT, WC_01] } });

        await onThreadForm(submittedFor(SUNSET_MT, { title: "New title" }), bindThreads(world.context));

        expect(world.configuration.storedConfigs()?.[0]).toStrictEqual({ ...SUNSET_MT, title: "New title" });
    });

    it("saves with a sunset, saying where to add the final note it lacks", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(
            onThreadForm(submittedFor(REGULAR_MT, { then: "save-sunset" }), bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast:
                'Saved regular-mt: it ends at its next rotation instead of rotating. It has no final note; to add one, open it again and choose "Save, then open the text form (body, end note, final note)".',
        });
        expect(world.configuration.storedConfigs()?.[0]).toStrictEqual({ ...REGULAR_MT, sunset: true });
    });

    it(
        "saves with a sunset on a thread with a final note, saying nothing of it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            const noted: ThreadConfig = { ...REGULAR_MT, finalNote: "Thanks, all." };
            const world = threadsWorld({ configuration: { storedConfigs: [noted, WC_01] } });

            await expect(
                onThreadForm(submittedFor(noted, { then: "save-sunset" }), bindThreads(world.context)),
            ).resolves.toStrictEqual({
                showToast: "Saved regular-mt: it ends at its next rotation instead of rotating.",
            });
        },
    );

    it("saves with the sunset cancelled", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld({ configuration: { storedConfigs: [SUNSET_MT, WC_01] } });

        await expect(
            onThreadForm(submittedFor(SUNSET_MT, { then: "save-cancel-sunset" }), bindThreads(world.context)),
        ).resolves.toStrictEqual({ showToast: "Cancelled regular-mt's sunset: it rotates as before." });
        expect(world.configuration.storedConfigs()?.[0]).toStrictEqual(REGULAR_MT);
    });

    it("starts an ended thread again", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const ended: ThreadConfig = { ...WC_01, ended: true };
        const world = threadsWorld({ configuration: { storedConfigs: [REGULAR_MT, ended] } });
        const event = submittedFor(ended, { then: "save-start-again", pin: "3", title: WC_01.title });

        const review = previewToken(await onThreadForm(event, bindThreads(world.context)));

        await expect(onThreadForm({ ...event, review }, bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Started wc-01 again: its new live post appears in a few seconds.",
        });
        expect(world.configuration.storedConfigs()?.[1]).toStrictEqual({ ...WC_01, enabled: true });
    });

    it("refuses to start a thread again as an eleventh running, beside Then", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const ended: ThreadConfig = { ...WC_01, ended: true };
        const running = Array.from({ length: 10 }, (_unused: unknown, index: number): ThreadConfig => ({
            ...REGULAR_MT,
            name: `t${String(index)}`,
            slot: null,
        }));
        const world = threadsWorld({ configuration: { storedConfigs: [ended, ...running] } });
        const event = submittedFor(ended, { then: "save-start-again", pin: "3", title: WC_01.title });

        const form = shown(await onThreadForm(event, bindThreads(world.context)));

        expect(fieldNamed(form.fields, "then")?.helpText).toBe(
            "11 managed threads would run. At most 10 managed threads can run at once.",
        );
    });

    it.for<readonly [string, ThreadConfig, string]>([
        ["End now on an ended thread", { ...REGULAR_MT, enabled: false, ended: true }, "end-now"],
        [
            "Start again on a running thread, which would drop its sunset",
            { ...REGULAR_MT, sunset: true },
            "save-start-again",
        ],
        ["a pause of a paused thread", { ...REGULAR_MT, enabled: false }, "save-pause"],
        [
            "a sunset on a one-off thread",
            { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: 48 },
            "save-sunset",
        ],
    ])(
        "refuses %s, which its form never offers, showing the form again",
        TEST_OPTIONS,
        async ([, config, then]): Promise<void> => {
            expect.assertions(3);

            silenceConsole("warn");
            const world = threadsWorld({ configuration: { storedConfigs: [config, WC_01] } });

            const form = shown(await onThreadForm(submittedFor(config, { then }), bindThreads(world.context)));

            expect(form.form).toBe("threadForm");
            expect(form.description).toContain(NOT_OFFERED_NOTICE);
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );

    it(
        "keeps the moderator's Then when the form is shown again for a value it does not take",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("warn");
            const world = threadsWorld();

            const form = shown(
                await onThreadForm(
                    submittedFor(REGULAR_MT, { then: "save-pause", maxComments: undefined }),
                    bindThreads(world.context),
                ),
            );

            expect(fieldNamed(form.fields, "then")?.defaultValue).toStrictEqual(["save-pause"]);
        },
    );

    it.for<readonly [string, string]>([
        ["end-now", "endNowForm"],
        ["rotate-now", "rotateNowForm"],
    ])(
        "saves nothing for %s, which opens %s, saying the changes were not saved",
        TEST_OPTIONS,
        async ([then, formName]): Promise<void> => {
            expect.assertions(3);

            const world = threadsWorld();

            const form = shown(
                await onThreadForm(submittedFor(REGULAR_MT, { then, title: "Unsaved" }), bindThreads(world.context)),
            );

            expect(form.form).toBe(formName);
            expect(form.description?.endsWith("Your changes in the thread form were not saved.")).toBe(true);
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );
});
