import { describe, expect, it, vi } from "vitest";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld, WC_01 } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { threadToken } from "../fields/threadTokens.js";
import { onDeleteForm } from "./deleteThread.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const OPENED = threadToken(fingerprint(REGULAR_MT), "regular-mt");
/** regular-mt ended, its live post still to end: its ending was interrupted, or left to a refresh. */
const ENDED: ThreadConfig = { ...REGULAR_MT, enabled: false, ended: true };
const ENDED_OPENED = threadToken(fingerprint(ENDED), "regular-mt");

function storedNames(configs: readonly ThreadConfig[] | undefined): readonly string[] | undefined {
    return configs?.map((config: ThreadConfig): string => config.name);
}

describe(onDeleteForm, (): void => {
    it("deletes the thread, which forgets it, its live post left as it is", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(
            onDeleteForm({ thread: OPENED, confirm: "delete" }, bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast: "Deleted regular-mt. Its live post stays pinned and open.",
        });
        expect(storedNames(world.configuration.storedConfigs())).toStrictEqual(["wc-01"]);
        expect(world.configuration.threadRefreshes.forget).toHaveBeenCalledExactlyOnceWith(["regular-mt"]);
    });

    it("keeps the thread when the moderator chose to", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();

        await expect(
            onDeleteForm({ thread: OPENED, confirm: "keep" }, bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast: "Kept regular-mt.",
        });
        expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
    });

    it("shows the delete form again for a choice it never offers", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("warn");
        const world = threadsWorld();

        await expect(
            onDeleteForm({ thread: OPENED, confirm: undefined }, bindThreads(world.context)).then(shown),
        ).resolves.toMatchObject({ form: "deleteThreadForm" });
        expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
    });

    it(
        "refuses a plain delete of an ended thread whose live post is still to end, which the form does not offer",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const world = threadsWorld({ configuration: { storedConfigs: [ENDED, WC_01] } });

            await expect(
                onDeleteForm({ thread: ENDED_OPENED, confirm: "delete" }, bindThreads(world.context)).then(shown),
            ).resolves.toMatchObject({ form: "deleteThreadForm" });
            expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "u/mod_user's delete form for thread config regular-mt held no choice it offers.",
            );
        },
    );

    it(
        "answers a stale form's plain delete of a thread ended since as a conflict, deleting nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("warn");
            // Opened while regular-mt ran; another moderator has ended it since, its live post still to end.
            const world = threadsWorld({ configuration: { storedConfigs: [ENDED, WC_01] } });

            const form = shown(await onDeleteForm({ thread: OPENED, confirm: "delete" }, bindThreads(world.context)));

            expect(form.form).toBe("threadForm");
            expect(storedNames(world.configuration.storedConfigs())).toStrictEqual(["regular-mt", "wc-01"]);
        },
    );

    it("deletes an ended thread whose ending is done", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld({ configuration: { storedConfigs: [ENDED, WC_01] } });
        world.rotation.livePosts.get.mockResolvedValue(undefined);

        await expect(
            onDeleteForm({ thread: ENDED_OPENED, confirm: "delete" }, bindThreads(world.context)),
        ).resolves.toStrictEqual({
            showToast: "Deleted regular-mt. Its live post stays pinned and open.",
        });
        expect(storedNames(world.configuration.storedConfigs())).toStrictEqual(["wc-01"]);
    });

    it(
        "shows the thread form after another moderator's change, deleting nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("warn");
            const world = threadsWorld({
                configuration: { storedConfigs: [{ ...REGULAR_MT, title: "Theirs" }, WC_01] },
            });

            const form = shown(await onDeleteForm({ thread: OPENED, confirm: "delete" }, bindThreads(world.context)));

            expect(form.form).toBe("threadForm");
            expect(storedNames(world.configuration.storedConfigs())).toStrictEqual(["regular-mt", "wc-01"]);
        },
    );

    it(
        "answers a delete delivered again with the threads form, the thread already gone",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const world = threadsWorld({ configuration: { storedConfigs: [WC_01] } });

            await expect(
                onDeleteForm({ thread: OPENED, confirm: "delete" }, bindThreads(world.context)).then(shown),
            ).resolves.toMatchObject({
                form: "threadsForm",
                description:
                    "Choose a thread to change it, or Add a thread, Import thread configs or Help. regular-mt was deleted since this form was opened. 0 of 10 running, 1 paused.",
            });
        },
    );
});
