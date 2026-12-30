import { describe, expect, it } from "vitest";
import { REPLACE_ENTRY } from "../../../../tests/support/changeFixtures.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { ListProblem } from "../../../configuration/views.js";
import { MAX_FIELD_TEXT } from "../../shared/displayText.js";
import { describeImportSummary, importedToast } from "./importText.js";
import type { SummarisedImport } from "./importText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const RUNNING: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    frequency: "sundays",
    postTime: "16:00",
    slot: 1,
    sticky: true,
    maxComments: 500,
    body: "Body",
};
const PAUSED: ThreadConfig = { ...RUNNING, name: "wc-01", enabled: false };

describe(importedToast, (): void => {
    it("counts each group, and says when nothing changed", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(importedToast(REPLACE_ENTRY)).toBe(
            "Imported thread configs: added 1, changed 1, deleted 1, paused 1, resumed 1.",
        );
        expect(importedToast({ ...REPLACE_ENTRY, added: [], changed: [], deleted: [], paused: [], resumed: [] })).toBe(
            "Imported thread configs: nothing changed.",
        );
    });
});

const NO_DIFF = { added: [], changed: [], deleted: [], paused: [], resumed: [] };
const SUMMARY: SummarisedImport = {
    kind: "summary",
    configs: [RUNNING, { ...PAUSED, name: "wc-12" }, { ...RUNNING, name: "new-mt", slot: 2 }],
    diff: {
        added: ["wc-12", "new-mt"],
        changed: ["regular-mt"],
        deleted: ["wc-03"],
        paused: ["wc-01"],
        resumed: ["wc-02"],
    },
    changedFields: [{ configName: "regular-mt", fields: ["title", "maxComments"] }],
    problems: [],
    listFingerprint: "0123456789abcdef",
    textFingerprint: "fedcba9876543210",
    matchesStored: false,
    replacesUnreadable: false,
};

describe(describeImportSummary, (): void => {
    it("shows each proposed monthly rule and UTC time for additions and edits", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const text = describeImportSummary({
            ...SUMMARY,
            configs: [
                { ...RUNNING, frequency: "monthly", monthly: "22" },
                { ...PAUSED, frequency: "monthly", monthly: "last-sunday" },
            ],
            diff: { ...NO_DIFF, added: ["wc-01"], changed: ["regular-mt"] },
            changedFields: [{ configName: "regular-mt", fields: ["monthly"] }],
        });

        expect(text).toContain("Monthly on day 22 at 16:00 UTC");
        expect(text).toContain("Monthly on the last Sunday at 16:00 UTC");
    });

    it("distinguishes a restart from a resume when both appear in an import", TEST_OPTIONS, (): void => {
        expect.assertions(1);
        expect(
            describeImportSummary({
                ...SUMMARY,
                configs: [RUNNING, { ...PAUSED, enabled: true }],
                diff: { ...NO_DIFF, changed: ["regular-mt"], resumed: ["regular-mt", "wc-01"] },
                changedFields: [{ configName: "regular-mt", fields: ["ended", "title"], restart: true }],
            }),
        ).toBe("Changes regular-mt: title.\nStarts regular-mt again with a new live post.\nResumes wc-01.");
    });

    it.for<readonly [string, SummarisedImport, string]>([
        [
            "each thread by name, in the order added, changed, deleted, paused, resumed",
            SUMMARY,
            [
                "Adds wc-12, paused.",
                "Adds new-mt, running: publishes a new live post.",
                "Changes regular-mt: title, comment cap.",
                "Deletes wc-03 and leaves any existing post unchanged.",
                "Pauses wc-01 and leaves any existing post unchanged.",
                "Resumes wc-02.",
            ].join("\n"),
        ],
        [
            "an unreadable list replaced, and what refuses the import",
            {
                ...SUMMARY,
                diff: { ...NO_DIFF, added: ["regular-mt"] },
                changedFields: [],
                problems: [{ kind: "tooManyRunning", count: 11 }],
                replacesUnreadable: true,
            },
            [
                "It replaces the stored thread configs, which can't be read.",
                "Adds regular-mt, running: publishes a new live post.",
                "It cannot be imported:",
                "11 managed threads would run. At most 10 managed threads can run at once.",
            ].join("\n"),
        ],
        ["nothing", { ...SUMMARY, diff: NO_DIFF, changedFields: [] }, "It changes nothing."],
        [
            "an ended thread added as ended",
            {
                ...SUMMARY,
                configs: [{ ...PAUSED, name: "budget", ended: true }],
                diff: { ...NO_DIFF, added: ["budget"] },
                changedFields: [],
            },
            "Adds budget, ended.",
        ],
    ])("words %s", TEST_OPTIONS, ([, summary, expected]): void => {
        expect.assertions(1);

        expect(describeImportSummary(summary)).toBe(expected);
    });

    it("cuts each long problem, and keeps every line", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const problem: ListProblem = {
            kind: "config",
            problem: { kind: "invalidSchema", errors: "e".repeat(MAX_FIELD_TEXT) },
        };
        const lead = "The thread configs are invalid: ";
        const cutProblem = `${lead}${"e".repeat(MAX_FIELD_TEXT - lead.length - 1)}…`;

        expect(
            describeImportSummary({ ...SUMMARY, diff: NO_DIFF, changedFields: [], problems: [problem, problem] }),
        ).toBe(["It cannot be imported:", cutProblem, cutProblem].join("\n"));
    });
});
