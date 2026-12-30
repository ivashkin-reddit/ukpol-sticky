import { describe, expect, it } from "vitest";
import { fieldNamed, fieldNames, optionLabels, optionValues } from "../../../../tests/support/formFields.js";
import { summaryToken } from "../fields/threadTokens.js";
import { layOutImport, layOutImportSummary, PASTE_LABEL } from "./importForms.js";
import type { ImportSummaryView } from "./importForms.js";
import type { SummarisedImport } from "./importText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const LIST_FP = "0123456789abcdef";
const TEXT_FP = "fedcba9876543210";
const REVISION_ID = "123e4567-e89b-12d3-a456-426614174000";
const SUMMARY: SummarisedImport = {
    kind: "summary",
    configs: [{ name: "wc-12", enabled: false, title: "T", maxComments: 5, body: "B" }],
    diff: { added: ["wc-12"], changed: [], deleted: [], paused: [], resumed: [] },
    changedFields: [],
    problems: [],
    listFingerprint: LIST_FP,
    textFingerprint: TEXT_FP,
    matchesStored: false,
    replacesUnreadable: false,
};

function summaryView(fields: Partial<ImportSummaryView> = {}): ImportSummaryView {
    return {
        summary: SUMMARY,
        source: "paste",
        sourceLabel: PASTE_LABEL,
        text: "- name: wc-12",
        notice: undefined,
        ...fields,
    };
}

describe(layOutImport, (): void => {
    it("offers the pasted text, then each backup revision by its reason", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const form = layOutImport({
            revisions: [{ revisionId: REVISION_ID, reason: "2026-11-15 10:02 UTC, u/mod_user: added wc-12" }],
            source: "paste",
            text: "",
            help: {},
            notice: undefined,
        });

        expect(optionLabels(form.fields, "source")).toStrictEqual([
            "The text pasted below",
            "2026-11-15 10:02 UTC, u/mod_user: added wc-12",
        ]);
        expect(optionValues(form.fields, "source")).toStrictEqual(["paste", `rev:${REVISION_ID}`]);
        expect(fieldNamed(form.fields, "yaml")?.helpText).toBe(
            "YAML in the backup page's format. Ignored when a revision is chosen. Up to 500,000 characters.",
        );
        expect(form.acceptLabel).toBe("Show what would change");
    });

    it("shows the moderator's choice and text again, with the problem beside the text", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutImport({
            revisions: [],
            source: "paste",
            text: "name: [unclosed",
            help: { yaml: "The text is not valid YAML." },
            notice: undefined,
        });

        expect(fieldNamed(form.fields, "yaml")).toMatchObject({
            defaultValue: "name: [unclosed",
            helpText: "The text is not valid YAML.",
        });
        expect(fieldNamed(form.fields, "source")?.defaultValue).toStrictEqual(["paste"]);
    });
});

describe(layOutImportSummary, (): void => {
    it("carries the summary's fingerprints and source, and offers Replace all", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const form = layOutImportSummary(summaryView());

        expect(fieldNames(form.fields)).toStrictEqual(["summaryOf", "changes", "yaml", "next"]);
        expect(optionValues(form.fields, "summaryOf")).toStrictEqual([summaryToken(LIST_FP, TEXT_FP, "paste")]);
        expect(fieldNamed(form.fields, "changes")?.defaultValue).toBe("Adds wc-12, paused.");
        expect(optionValues(form.fields, "next")).toStrictEqual(["replace", "again"]);
    });

    it("lists every change, however long the summary", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const added = Array.from(
            { length: 20 },
            (_unused: unknown, index: number): string => `weekly-thread-${String(index)}`,
        );
        const form = layOutImportSummary(summaryView({ summary: { ...SUMMARY, diff: { ...SUMMARY.diff, added } } }));

        expect(fieldNamed(form.fields, "changes")?.defaultValue).toBe(
            added.map((name: string): string => `Adds ${name}, paused.`).join("\n"),
        );
    });

    it("offers only Show again when something would refuse the import", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutImportSummary(
            summaryView({ summary: { ...SUMMARY, problems: [{ kind: "nameTaken", configName: "wc-12" }] } }),
        );

        expect(optionValues(form.fields, "next")).toStrictEqual(["again"]);
        expect(fieldNamed(form.fields, "next")?.defaultValue).toStrictEqual(["again"]);
        expect(form.description).toBe(
            "What importing this source would change. It cannot be imported until the problems listed are fixed.",
        );
    });

    it("shows no text to edit for a backup revision", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutImportSummary(
            summaryView({
                source: `rev:${REVISION_ID}`,
                sourceLabel: "2026-11-15 10:02 UTC, u/mod_user",
                text: undefined,
            }),
        );

        expect(fieldNames(form.fields)).toStrictEqual(["summaryOf", "changes", "next"]);
        expect(optionLabels(form.fields, "summaryOf")).toStrictEqual(["2026-11-15 10:02 UTC, u/mod_user"]);
    });
});

describe("the import forms' prompts", (): void => {
    const importForm = layOutImport({ revisions: [], source: "paste", text: "", help: {}, notice: "Shown again." });

    it("say what the import form is for, before a notice", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(importForm.description).toBe(
            "Replace every thread config with the text pasted below, or with an earlier backup. The next form shows what would change before anything does. Shown again.",
        );
    });

    it("say beside Source what a revision does", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(fieldNamed(importForm.fields, "source")?.helpText).toBe(
            "The text pasted below, or one of the backup page's last 25 revisions, each named after the change it followed. Choosing a revision undoes every change after it.",
        );
    });

    it("say what the summary is for, then a notice, then whether it can be imported", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutImportSummary(summaryView({ notice: "Shown again." }));

        expect(form.description).toBe(
            "What importing this source would change. Shown again. Nothing changes until you choose Replace all thread configs.",
        );
        expect(fieldNamed(form.fields, "next")?.helpText).toBe(
            "Replace all thread configs makes the list exactly as summarised. Show what would change again reads the source again, with your edits.",
        );
    });
});
