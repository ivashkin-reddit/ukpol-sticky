import { describe, expect, it, vi } from "vitest";
import { backupRevisionId } from "../../../../tests/support/fakeBackup.js";
import { fieldNamed, fieldNames, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { REGULAR_MT, shown, threadsWorld, WC_01 } from "../../../../tests/support/threadsWorld.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { summaryToken } from "../fields/threadTokens.js";
import { onImportForm, onImportSummaryForm } from "./importThreads.js";

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** One paused thread, wc-12, as YAML in the backup page's format. */
const PASTE = ["name: wc-12", "enabled: false", "title: World Cup", "maxComments: 2000", "body: Match body"].join("\n");
const REASON = "2026-11-15 10:02 UTC, u/mod_user: added wc-12";

function storedNames(configs: readonly ThreadConfig[] | undefined): readonly string[] | undefined {
    return configs?.map((config: ThreadConfig): string => config.name);
}

describe(onImportForm, (): void => {
    it("summarises a paste against the stored threads, changing nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const world = threadsWorld();

        const form = shown(await onImportForm({ source: "paste", yaml: PASTE }, bindThreads(world.context)));

        expect(form.form).toBe("importSummaryForm");
        expect(optionValues(form.fields, "summaryOf")).toStrictEqual([
            summaryToken(world.configuration.listFingerprint(), fingerprint(PASTE), "paste"),
        ]);
        expect(fieldNamed(form.fields, "changes")?.defaultValue).toBe(
            [
                "Adds wc-12, paused.",
                "Deletes regular-mt and leaves any existing post unchanged.",
                "Deletes wc-01 and leaves any existing post unchanged.",
            ].join("\n"),
        );
        expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
    });

    it(
        "summarises a backup revision, named by its reason, with no text to edit",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const world = threadsWorld({
                configuration: {
                    backupRevisions: [{ revisionId: backupRevisionId(1), content: PASTE, reason: REASON }],
                },
            });

            const form = shown(
                await onImportForm(
                    { source: `rev:${backupRevisionId(1)}`, yaml: undefined },
                    bindThreads(world.context),
                ),
            );

            expect(optionLabels(form.fields, "summaryOf")).toStrictEqual([REASON]);
            expect(fieldNames(form.fields)).toStrictEqual(["summaryOf", "changes", "next"]);
            expect(world.configuration.backupPage.revisions).toHaveBeenCalledExactlyOnceWith(25);
        },
    );

    it.for<readonly [string, Readonly<{ source: string; yaml: string | undefined }>, string, string]>([
        [
            "no text pasted",
            { source: "paste", yaml: undefined },
            "yaml",
            "Paste the thread configs, or choose a backup revision.",
        ],
        [
            "a revision the backup page no longer lists",
            { source: "rev:123e4567-e89b-12d3-a456-426614174000", yaml: undefined },
            "source",
            "That revision is no longer among the backup page's last 25. Choose another.",
        ],
        [
            "text too long to import",
            { source: "paste", yaml: "x".repeat(500_001) },
            "yaml",
            "This is 500,001 characters; at most 500,000 fit.",
        ],
        ["text that is not YAML", { source: "paste", yaml: "name: [unclosed" }, "yaml", "The text is not valid YAML:"],
    ])("shows the import form again after %s", TEST_OPTIONS, async ([, event, field, help]): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();

        const form = shown(await onImportForm(event, bindThreads(world.context)));

        expect(form.form).toBe("importForm");
        expect(fieldNamed(form.fields, field)?.helpText).toContain(help);
    });
});

describe(onImportSummaryForm, (): void => {
    function summarised(listFingerprint: string): string {
        return summaryToken(listFingerprint, fingerprint(PASTE), "paste");
    }

    it("replaces every thread config with the summarised paste", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = threadsWorld();
        const token = summarised(world.configuration.listFingerprint());

        await expect(
            onImportSummaryForm({ summaryOf: token, yaml: PASTE, next: "replace" }, bindThreads(world.context)),
        ).resolves.toStrictEqual({ showToast: "Imported thread configs: added 1, deleted 2." });
        expect(storedNames(world.configuration.storedConfigs())).toStrictEqual(["wc-12"]);
    });

    it(
        "shows the new summary, replacing nothing, when the text was edited, and warns",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const world = threadsWorld();
            const token = summarised(world.configuration.listFingerprint());

            const form = shown(
                await onImportSummaryForm(
                    { summaryOf: token, yaml: `${PASTE}\n`, next: "replace" },
                    bindThreads(world.context),
                ),
            );

            expect(form.description).toContain("The text changed: this is what it would do now.");
            expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "u/mod_user's import summary no longer matches its pasted text; showed a fresh one.",
            );
        },
    );

    it(
        "shows a fresh summary, replacing nothing, when the threads changed since, and warns",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const world = threadsWorld();
            const token = summarised(fingerprint("the list as it was"));

            const form = shown(
                await onImportSummaryForm(
                    { summaryOf: token, yaml: PASTE, next: "replace" },
                    bindThreads(world.context),
                ),
            );

            expect(form.description).toContain("The threads changed since this summary: this is what it would do now.");
            expect(storedNames(world.configuration.storedConfigs())).toStrictEqual(["regular-mt", "wc-01"]);
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "u/mod_user's import met a change to the thread configs since its summary; showed a fresh one.",
            );
        },
    );

    it(
        "says the threads changed since when the summary is shown again, before any Replace all, refusing nothing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const world = threadsWorld();
            const token = summarised(fingerprint("the list as it was"));

            const form = shown(
                await onImportSummaryForm({ summaryOf: token, yaml: PASTE, next: "again" }, bindThreads(world.context)),
            );

            expect(form.description).toContain("The threads changed since this summary: this is what it would do now.");
            expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
            expect(warnSpy).not.toHaveBeenCalled();
        },
    );

    it("shows the summary again on Show what would change again", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();
        const token = summarised(world.configuration.listFingerprint());

        await expect(
            onImportSummaryForm({ summaryOf: token, yaml: PASTE, next: "again" }, bindThreads(world.context)).then(
                shown,
            ),
        ).resolves.toMatchObject({ form: "importSummaryForm" });
        expect(world.configuration.threadConfigStore.begin).not.toHaveBeenCalled();
    });

    it("replaces nothing while something would refuse the import", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const world = threadsWorld();
        const eleven = Array.from({ length: 11 }, (_unused: unknown, index: number): string =>
            [`name: t${String(index)}`, "enabled: true", "title: T", "maxComments: 5", "body: B"].join("\n"),
        ).join("\n---\n");
        const token = summaryToken(world.configuration.listFingerprint(), fingerprint(eleven), "paste");

        const form = shown(
            await onImportSummaryForm({ summaryOf: token, yaml: eleven, next: "replace" }, bindThreads(world.context)),
        );

        expect(optionValues(form.fields, "next")).toStrictEqual(["again"]);
        expect(storedNames(world.configuration.storedConfigs())).toStrictEqual([REGULAR_MT.name, WC_01.name]);
    });

    it("shows the import form when the form names no summary", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const world = threadsWorld();

        const form = shown(
            await onImportSummaryForm({ summaryOf: "paste", yaml: PASTE, next: "replace" }, bindThreads(world.context)),
        );

        expect(form.description).toContain("Sticky Manager could not read that form.");
    });
});
