import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import { fieldNamed, optionValues } from "../../../tests/support/formFields.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld, WIKI_MOD } from "../../../tests/support/threadsWorld.js";
import type { Caller } from "../../access/index.js";
import type { ThreadsContext } from "../../composition/index.js";
import { bindThreads } from "../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../composition/ports.js";
import type * as Composition from "../../composition/ports.js";
import { fingerprint } from "../../configuration/index.js";
import { onAddForm } from "./creation/addThread.js";
import { onLivePostTextForm } from "./editing/editLivePostText.js";
import { onTextForm } from "./editing/editTexts.js";
import { onThreadForm } from "./editing/editThread.js";
import { settingsFieldFingerprints } from "./fields/threadMerge.js";
import { livePostToken, threadToken } from "./fields/threadTokens.js";
import { onImportForm, onImportSummaryForm } from "./imports/importThreads.js";
import { onDeleteForm } from "./lifecycle/deleteThread.js";
import { onEndNowForm } from "./lifecycle/endNow.js";
import { onRotateNowForm } from "./lifecycle/rotateNow.js";
import { onThreadsForm, onThreadsMenu } from "./threads.js";

vi.mock(import("../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** Each threads handler, run with a submission that names regular-mt where it names anything. */
const HANDLERS: readonly (readonly [string, (context: ThreadsContext) => Promise<UiResponse>])[] = [
    ["the threads menu", async (context: ThreadsContext): Promise<UiResponse> => await onThreadsMenu({}, context)],
    [
        "the threads form",
        async (context: ThreadsContext): Promise<UiResponse> => await onThreadsForm({ open: "action:add" }, context),
    ],
    [
        "a thread change",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onThreadForm(
                {
                    thread: threadToken(fingerprint(REGULAR_MT), "regular-mt"),
                    title: "T",
                    frequency: "daily",
                    postTime: "12:00",
                    maxComments: 5,
                    ageLimit: undefined,
                    pin: "none",
                    lockOnRefresh: false,
                    then: "save",
                },
                context,
            ),
    ],
    [
        "a text change",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onTextForm(
                {
                    thread: threadToken(fingerprint(REGULAR_MT), "regular-mt"),
                    body: "B",
                    endNote: undefined,
                    finalNote: undefined,
                    ownText: undefined,
                },
                context,
            ),
    ],
    [
        "a live post text change",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onLivePostTextForm({ livePost: `${fingerprint("Body")}:t3_live:regular-mt`, text: "Mine" }, context),
    ],
    [
        "a thread deletion",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onDeleteForm(
                { thread: threadToken(fingerprint(REGULAR_MT), "regular-mt"), confirm: "delete" },
                context,
            ),
    ],
    [
        "a new thread",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onAddForm(
                {
                    name: "wc-12",
                    title: "T",
                    frequency: "comment-cap",
                    postTime: undefined,
                    maxComments: 5,
                    ageLimit: undefined,
                    pin: "none",
                    lockOnRefresh: false,
                    body: "B",
                    endNote: undefined,
                    finalNote: undefined,
                    start: "paused",
                },
                context,
            ),
    ],
    [
        "an ending",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onEndNowForm(
                { thread: threadToken(fingerprint(REGULAR_MT), "regular-mt"), finalNote: undefined, confirm: "end" },
                context,
            ),
    ],
    [
        "a rotation",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onRotateNowForm(
                { livePost: livePostToken(fingerprint(REGULAR_MT), "t3_live", "regular-mt"), confirm: "rotate" },
                context,
            ),
    ],
    [
        "an import summary",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onImportForm({ source: "paste", yaml: "[]" }, context),
    ],
    [
        "an import",
        async (context: ThreadsContext): Promise<UiResponse> =>
            await onImportSummaryForm({ summaryOf: "token", yaml: undefined, next: "replace" }, context),
    ],
];

describe("the threads handlers' permission check", (): void => {
    it.for(HANDLERS)(
        "refuses %s to a caller who is not a moderator, before reading anything",
        TEST_OPTIONS,
        async ([what, handle]): Promise<void> => {
            expect.assertions(4);

            const warnSpy = silenceConsole("warn");
            const caller: Caller = { kind: "other", username: "someone" };
            const world = threadsWorld({ caller });

            await expect(handle(bindThreads(world.context))).resolves.toStrictEqual({
                showToast: "Only moderators of r/testsub can manage threads with Sticky Manager.",
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                `Refused ${what} to u/someone: not a moderator of r/testsub.`,
            );
            expect(world.configuration.threadConfigStore.read).not.toHaveBeenCalled();
            expect(world.configuration.backupPage.revisions).not.toHaveBeenCalled();
        },
    );

    it.for(HANDLERS)(
        "refuses %s to a moderator without the Everything or Posts permission, before reading anything",
        TEST_OPTIONS,
        async ([what, handle]): Promise<void> => {
            expect.assertions(4);

            const warnSpy = silenceConsole("warn");
            const world = threadsWorld({ caller: { kind: "moderator", moderator: WIKI_MOD } });

            await expect(handle(bindThreads(world.context))).resolves.toStrictEqual({
                showToast: "Managing threads with Sticky Manager needs the Everything or Posts moderator permission.",
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                `Refused ${what} to u/wiki_mod: needs the Everything or Posts permission.`,
            );
            expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
            expect(world.rotation.livePosts.get).not.toHaveBeenCalled();
        },
    );
});

describe(onThreadsMenu, (): void => {
    it(
        "answers the threads form: how many run, each thread's line, and a choice of each",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const world = threadsWorld();

            const form = shown(await onThreadsMenu({}, bindThreads(world.context)));

            expect(form.form).toBe("threadsForm");
            expect(fieldNamed(form.fields, "threads")?.defaultValue).toBe(
                "regular-mt: running, Sundays 16:00 UTC, slot 1\nwc-01: paused",
            );
            expect(optionValues(form.fields, "open")).toStrictEqual([
                "thread:regular-mt",
                "thread:wc-01",
                "action:add",
                "action:drafts",
                "action:pauseAll",
                "action:import",
                "action:help",
            ]);
        },
    );

    it("offers only Import when the stored thread configs cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld({ configuration: { unreadableList: "not JSON" } });

        const form = shown(await onThreadsMenu({}, bindThreads(world.context)));

        expect(form.description).toBe(
            "Sticky Manager can't read its stored thread configs. Restore the latest backup with Import.",
        );
        expect(optionValues(form.fields, "open")).toStrictEqual(["action:import", "action:help"]);
    });
});

describe(onThreadsForm, (): void => {
    it(
        "opens the chosen thread's form, carrying the thread's fingerprint now",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const world = threadsWorld();

            const form = shown(await onThreadsForm({ open: "thread:regular-mt" }, bindThreads(world.context)));

            expect(form.form).toBe("threadForm");
            expect(optionValues(form.fields, "thread")).toStrictEqual([
                threadToken(fingerprint(REGULAR_MT), "regular-mt", settingsFieldFingerprints(REGULAR_MT)),
            ]);
            expect(form.description).toBe(
                'Change regular-mt\'s settings, then choose what Continue does. Running. Live post: "Weekly megathread 15 November", 312 of 500 comments.',
            );
        },
    );

    it.for<readonly [string, string, string]>([
        ["Add a thread", "action:add", "addThreadForm"],
        ["Import thread configs", "action:import", "importForm"],
        ["Help", "action:help", "helpForm"],
    ])("opens %s's form", TEST_OPTIONS, async ([, open, formName]): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld();

        await expect(onThreadsForm({ open }, bindThreads(world.context)).then(shown)).resolves.toMatchObject({
            form: formName,
        });
    });

    it.for<readonly [string, string | undefined, string]>([
        ["a thread deleted since", "thread:gone", "gone was deleted since this form was opened."],
        ["no choice", undefined, "Choose a thread, Add a thread, Import thread configs or Help."],
        ["a choice no form offers", "other", "Choose a thread, Add a thread, Import thread configs or Help."],
    ])("shows the threads form again after %s", TEST_OPTIONS, async ([, open, notice]): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();

        const form = shown(await onThreadsForm({ open }, bindThreads(world.context)));

        expect(form.form).toBe("threadsForm");
        // The notice follows the form's purpose.
        expect(form.description).toContain(notice);
    });

    it("names the slots other threads hold in the thread form's Pin choice", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld();

        const form = shown(await onThreadsForm({ open: "thread:regular-mt" }, bindThreads(world.context)));

        expect(fieldNamed(form.fields, "pin")?.options?.map(({ label }): string => label)).toContain(
            "Slot 3: wc-01 (paused, reserved)",
        );
    });

    it("duplicates settings and text into an unsaved unpinned draft", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const world = threadsWorld();
        const view = shown(await onThreadsForm({ open: "duplicate:regular-mt" }, bindThreads(world.context)));

        expect(view.form).toBe("addThreadForm");
        expect(
            view.fields
                .filter((field): boolean => field.name === "pin" || field.name === "start")
                .map((field): unknown => field.defaultValue),
        ).toStrictEqual([["none"], ["paused"]]);
        expect(world.configuration.storedConfigs()).toHaveLength(2);
    });
});
