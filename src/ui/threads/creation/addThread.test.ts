import { describe, expect, it, vi } from "vitest";
import { fieldNamed } from "../../../../tests/support/formFields.js";
import { previewToken } from "../../../../tests/support/preview.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { shown, threadsWorld } from "../../../../tests/support/threadsWorld.js";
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

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** An add form submission of wc-12, a thread at its comment cap, with `fields`. */
function submitted(fields: Partial<AddFormEvent> = {}): AddFormEvent {
    return {
        name: "wc-12",
        title: "World Cup match thread",
        frequency: "comment-cap",
        postTime: undefined,
        maxComments: 2000,
        ageLimit: undefined,
        pin: "none",
        lockOnRefresh: false,
        body: "Match body",
        endNote: undefined,
        finalNote: undefined,
        start: "running",
        ...fields,
    };
}

function storedNamed(configs: readonly ThreadConfig[] | undefined, configName: string): ThreadConfig | undefined {
    return configs?.find((config: ThreadConfig): boolean => config.name === configName);
}

describe(onAddForm, (): void => {
    it("adds a running thread, whose first live post follows", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const world = threadsWorld();

        const review = previewToken(await onAddForm(submitted(), bindThreads(world.context)));

        await expect(onAddForm(submitted({ review }), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Added wc-12; its first live post appears in a few seconds.",
        });
        expect(storedNamed(world.configuration.storedConfigs(), "wc-12")).toStrictEqual({
            name: "wc-12",
            enabled: true,
            title: "World Cup match thread",
            maxComments: 2000,
            body: "Match body",
        });
        expect(world.configuration.threadRefreshes.request).toHaveBeenCalledExactlyOnceWith(
            "wc-12",
            "u/mod_user added it",
        );
    });

    it("adds a paused thread, with its pin, schedule, lock and end note", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();
        const event = submitted({
            frequency: "daily",
            postTime: "12:30",
            pin: "keep",
            lockOnRefresh: true,
            endNote: "Continued in {{new post}}.",
            start: "paused",
        });

        await expect(onAddForm(event, bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Added wc-12, paused.",
        });
        expect(storedNamed(world.configuration.storedConfigs(), "wc-12")).toStrictEqual({
            name: "wc-12",
            enabled: false,
            title: "World Cup match thread",
            frequency: "daily",
            postTime: "12:30",
            sticky: true,
            maxComments: 2000,
            lockOnRefresh: true,
            body: "Match body",
            endNote: "Continued in {{new post}}.",
        });
    });

    it("shows the form again with a name already taken beside the name", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onAddForm(submitted({ name: "regular-mt" }), bindThreads(world.context)));

        expect(fieldNamed(form.fields, "name")).toMatchObject({
            defaultValue: "regular-mt",
            helpText: "A thread named regular-mt already exists.",
        });
        expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
    });

    it.for<readonly [string, Partial<AddFormEvent>, string, string]>([
        ["a Start it never offers", { start: "later" }, "description", "Some choices were not ones this form offers."],
        ["no body", { body: undefined }, "body", "This can't be empty."],
        ["no comment cap", { maxComments: undefined }, "maxComments", "Set a whole number of comments, 1 or more."],
    ])(
        "shows the form again, adding nothing, after %s",
        TEST_OPTIONS,
        async ([, fields, where, text]): Promise<void> => {
            expect.assertions(2);

            silenceConsole("warn");
            const world = threadsWorld();

            const form = shown(await onAddForm(submitted(fields), bindThreads(world.context)));

            expect(where === "description" ? form.description : fieldNamed(form.fields, where)?.helpText).toContain(
                text,
            );
            expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
        },
    );

    it("answers an add delivered again as saved", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = threadsWorld();
        const review = previewToken(await onAddForm(submitted(), bindThreads(world.context)));
        await onAddForm(submitted({ review }), bindThreads(world.context));

        await expect(onAddForm(submitted(), bindThreads(world.context))).resolves.toStrictEqual({
            showToast: "Saved wc-12.",
        });
    });

    it("requires a new review if the submitted title changes", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const world = threadsWorld();
        const first = await onAddForm(submitted(), bindThreads(world.context));

        expect(shown(first).form).toBe("addThreadForm");

        const review = previewToken(first);
        const changed = await onAddForm(submitted({ review, title: "Changed" }), bindThreads(world.context));

        expect(previewToken(changed)).not.toBe(review);
        expect(world.configuration.threadRefreshes.request).not.toHaveBeenCalled();
    });
});
