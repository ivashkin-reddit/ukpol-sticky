import { describe, expect, it, vi } from "vitest";
import { fieldNamed, optionValues } from "../../../../tests/support/formFields.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld, WC_01 } from "../../../../tests/support/threadsWorld.js";
import type { ThreadEntry } from "../../../changes/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/index.js";
import type * as Composition from "../../../composition/index.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { settingsFieldFingerprints } from "../fields/threadMerge.js";
import { threadToken } from "../fields/threadTokens.js";
import { onThreadForm } from "./editThread.js";
import type { ThreadFormEvent } from "./editThread.js";

vi.mock(import("../../../composition/index.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** The thread form's purpose, which opens its description before any notice. */
const PURPOSE = "Change regular-mt's settings, then choose what Continue does. ";

/** regular-mt with the title another moderator saved after the form opened. */
const THEIRS: ThreadConfig = { ...REGULAR_MT, title: "Theirs" };
const THEIR_ENTRY: ThreadEntry = {
    kind: "thread",
    at: new Date("2026-11-15T09:58:00Z"),
    moderator: "other_mod",
    action: "changed",
    configName: "regular-mt",
    fields: [{ field: "title", before: REGULAR_MT.title, after: "Theirs" }],
};

/** regular-mt's thread form as submitted unchanged, but for `fields`. */
function submitted(fields: Partial<ThreadFormEvent> = {}): ThreadFormEvent {
    return {
        thread: threadToken(fingerprint(REGULAR_MT), "regular-mt", settingsFieldFingerprints(REGULAR_MT)),
        title: REGULAR_MT.title,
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

function storedNamed(configs: readonly ThreadConfig[] | undefined, configName: string): ThreadConfig | undefined {
    return configs?.find((config: ThreadConfig): boolean => config.name === configName);
}

describe(onThreadForm, (): void => {
    it("saves the settings, refreshes the live post and says what changed", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(onThreadForm(submitted({ title: "New title" }), world.context)).resolves.toStrictEqual({
            showToast: "Saved regular-mt: title. Its live post updates in a few seconds.",
        });
        expect(storedNamed(world.configuration.storedConfigs(), "regular-mt")?.title).toBe("New title");
        expect(world.configuration.threadRefreshes.request).toHaveBeenCalledExactlyOnceWith(
            "regular-mt",
            "u/mod_user changed it",
        );
    });

    it("saves, then opens the text form saying what was saved", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();

        const form = shown(await onThreadForm(submitted({ title: "New title", then: "save-text" }), world.context));

        expect(form.form).toBe("threadTextForm");
        expect(form.description).toContain("Saved regular-mt: title. Its live post updates in a few seconds.");
    });

    it("pauses the thread on Save and pause", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(onThreadForm(submitted({ then: "save-pause" }), world.context)).resolves.toStrictEqual({
            showToast: "Paused regular-mt. Its live post stays pinned and open.",
        });
        expect(storedNamed(world.configuration.storedConfigs(), "regular-mt")?.enabled).toBe(false);
    });

    it("finds nothing to change in a form saved as it opened", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();

        await expect(onThreadForm(submitted(), world.context)).resolves.toStrictEqual({
            showToast: "Nothing to change.",
        });
        expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
    });

    it(
        "opens the delete form without saving, saying the form's changes were not saved",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const world = threadsWorld();

            const form = shown(await onThreadForm(submitted({ title: "Unsaved", then: "delete" }), world.context));

            expect(form.form).toBe("deleteThreadForm");
            expect(form.description).toContain("Your changes in the thread form were not saved.");
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );

    it(
        "shows the form again after another moderator's change to the same field, keeping the moderator's value, with fresh fingerprints and who changed what",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            silenceConsole("warn");
            const world = threadsWorld({ configuration: { storedConfigs: [THEIRS, WC_01], changes: [THEIR_ENTRY] } });

            const form = shown(await onThreadForm(submitted({ title: "Mine" }), world.context));

            expect(
                form.description?.startsWith(
                    `${
                        PURPOSE
                    }u/other_mod changed regular-mt at 2026-11-15 09:58 UTC since you opened it. The form shows that change, with your own changes kept; save again to apply them.`,
                ),
            ).toBe(true);
            expect(fieldNamed(form.fields, "title")).toMatchObject({
                defaultValue: "Mine",
                helpText:
                    "u/other_mod changed this at 2026-11-15 09:58 UTC; it is now Theirs. Yours is kept; save to apply it, or change it.",
            });
            expect(optionValues(form.fields, "thread")).toStrictEqual([
                threadToken(fingerprint(THEIRS), "regular-mt", settingsFieldFingerprints(THEIRS)),
            ]);
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );

    it(
        "merges another moderator's change to a field the moderator left as opened, so a second save keeps it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            // The playtest's case: one moderator saved a title while another's form, opened before, changed the cap.
            silenceConsole("warn");
            const world = threadsWorld({ configuration: { storedConfigs: [THEIRS, WC_01], changes: [THEIR_ENTRY] } });

            const form = shown(await onThreadForm(submitted({ maxComments: 1000 }), world.context));

            expect(fieldNamed(form.fields, "title")).toMatchObject({
                defaultValue: "Theirs",
                helpText: "u/other_mod changed this at 2026-11-15 09:58 UTC; it is now Theirs.",
            });
            expect(fieldNamed(form.fields, "maxComments")).toMatchObject({ defaultValue: 1000 });
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
        },
    );

    it(
        "shows the moderator's values unmerged when the form carried no fields' fingerprints",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("warn");
            const world = threadsWorld({ configuration: { storedConfigs: [THEIRS, WC_01], changes: [THEIR_ENTRY] } });
            const unfingerprinted = threadToken(fingerprint(REGULAR_MT), "regular-mt");

            const form = shown(
                await onThreadForm(submitted({ thread: unfingerprinted, maxComments: 1000 }), world.context),
            );

            expect(
                form.description?.startsWith(
                    `${
                        PURPOSE
                    }u/other_mod changed regular-mt at 2026-11-15 09:58 UTC since you opened it. Your values are below; save again to apply them.`,
                ),
            ).toBe(true);
            expect(fieldNamed(form.fields, "title")).toMatchObject({ defaultValue: REGULAR_MT.title });
        },
    );

    it("shows the form again with each problem beside its field", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onThreadForm(submitted({ title: "  " }), world.context));

        expect(fieldNamed(form.fields, "title")).toMatchObject({
            defaultValue: "  ",
            helpText: "regular-mt: its title is empty.",
        });
        expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
    });

    it("shows too many running beside Then", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const running = Array.from({ length: 10 }, (_unused: unknown, index: number): ThreadConfig => ({
            ...REGULAR_MT,
            name: `t${String(index)}`,
            slot: null,
        }));
        const world = threadsWorld({ configuration: { storedConfigs: [WC_01, ...running] } });
        const event = {
            ...submitted({ then: "save-resume", pin: "3" }),
            thread: threadToken(fingerprint(WC_01), "wc-01"),
        };

        const form = shown(await onThreadForm({ ...event, title: WC_01.title }, world.context));

        expect(fieldNamed(form.fields, "then")?.helpText).toBe(
            "11 managed threads would run. At most 10 managed threads can run at once.",
        );
    });

    it.for<readonly [string, Partial<ThreadFormEvent>, string, string | undefined]>([
        [
            "a frequency it never offers",
            { frequency: "hourly" },
            "notice",
            "Some choices were not ones this form offers. Check them and save again.",
        ],
        [
            "a pin it never offers",
            { pin: "7" },
            "notice",
            "Some choices were not ones this form offers. Check them and save again.",
        ],
        [
            "a Then it never offers",
            { then: "publish" },
            "notice",
            "Some choices were not ones this form offers. Check them and save again.",
        ],
        ["a comment cap below 1", { maxComments: 0 }, "maxComments", "Set a whole number of comments, 1 or more."],
        ["no comment cap", { maxComments: undefined }, "maxComments", "Set a whole number of comments, 1 or more."],
    ])(
        "shows the form again, saving nothing, after %s",
        TEST_OPTIONS,
        async ([, fields, where, text]): Promise<void> => {
            expect.assertions(2);

            silenceConsole("warn");
            const world = threadsWorld();

            const form = shown(await onThreadForm(submitted(fields), world.context));

            expect(
                where === "notice"
                    ? form.description?.startsWith(`${PURPOSE}${text ?? ""}`)
                    : fieldNamed(form.fields, where)?.helpText === text,
            ).toBe(true);
            expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
        },
    );

    it("shows the threads form when the form names no thread", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(await onThreadForm(submitted({ thread: "regular-mt" }), world.context));

        expect(form.description).toContain("Sticky Manager could not read that form. Open it again from here.");
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith("u/mod_user submitted a threads form that names no thread.");
    });
});
