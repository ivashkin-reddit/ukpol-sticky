import { describe, expect, it } from "vitest";
import type { ThreadConfig } from "../domain/threadConfig.js";
import { backupDocumentsLength, backupReason, writeBackupPage } from "./backupFormat.js";
import type { BackupHeader } from "./backupFormat.js";
import { readThreadConfigsText } from "./threadConfigsText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const HEADER: BackupHeader = {
    savedAt: new Date("2026-11-15T10:02:00Z"),
    by: "u/mod_user",
    what: "changed regular-mt (title, body)",
};

// Text YAML could misread: a comment sign, template braces, a title that looks like a time, leading, trailing and
// blank-line whitespace, a tab, a document marker and a table in a body, Unicode, no final newline, words YAML reads
// as other types, a carriage return, and a last body ending in blank lines, which the wiki's stripping of the page's
// final newline would shorten.
const TRICKY: readonly ThreadConfig[] = [
    {
        name: "regular-mt",
        enabled: true,
        title: "Megathread {{date d MMMM yyyy}} # not a comment",
        frequency: "sundays",
        postTime: "16:00",
        sticky: true,
        slot: 1,
        maxComments: 5000,
        lockOnRefresh: true,
        endNote: "Continued in {{new post}}",
        body: "  Leading spaces\n\tA tab\nTrailing spaces   \n\n\n---\n| a | table |\nUnicode £ € — “quotes” 🇬🇧\n",
    },
    { name: "wc-01", enabled: false, title: "12:30", maxComments: 2, body: "no final newline", endNote: "" },
    { name: "yes", enabled: true, title: "null", maxComments: 1, body: "true\r\nfalse" },
    { name: "last", enabled: true, title: "- dash", maxComments: 1, body: "Ends in blank lines\n\n\n" },
];

describe(writeBackupPage, (): void => {
    it("reads back as the same thread configs, with its trailing newlines stripped or not", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const page = writeBackupPage(TRICKY, HEADER);

        expect(page.endsWith("\n# End of the backup.\n")).toBe(true);
        expect(readThreadConfigsText(page)).toStrictEqual({ kind: "valid", configs: TRICKY });
        expect(readThreadConfigsText(page.trimEnd())).toStrictEqual({ kind: "valid", configs: TRICKY });
    });

    it("opens with the header, whose text cannot end a comment line", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const page = writeBackupPage(TRICKY, { ...HEADER, what: "changed x\n---\nname: injected\u2028more" });

        expect(page.split("\n").slice(0, 2)).toStrictEqual([
            "# Sticky Manager's backup of its thread configs.",
            "# Saved 2026-11-15 10:02 UTC by u/mod_user: changed x --- name: injected more.",
        ]);
        expect(readThreadConfigsText(page)).toStrictEqual({ kind: "valid", configs: TRICKY });
    });

    it("cuts a long description so the header fits its allowance", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const page = writeBackupPage([], { ...HEADER, what: "x".repeat(5000) });

        expect(page.length).toBeLessThanOrEqual(1000);
        expect(page).toContain("x….");
    });

    it("writes no documents for no thread configs, which reads back as none", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readThreadConfigsText(writeBackupPage([], HEADER))).toStrictEqual({ kind: "valid", configs: [] });
    });

    it("writes fields in the config page's order, leaving unset ones out", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const page = writeBackupPage(
            [{ name: "a", enabled: true, title: "A", maxComments: 1, body: "b", slot: null }],
            HEADER,
        );

        expect(page.slice(page.indexOf("---"))).toBe(
            "---\nname: a\nenabled: true\ntitle: A\nmaxComments: 1\nbody: b\n# End of the backup.\n",
        );
    });
});

describe(backupDocumentsLength, (): void => {
    it("is the page's length less its header", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const page = writeBackupPage(TRICKY, HEADER);
        const headerLength = writeBackupPage([], HEADER).length;

        expect(backupDocumentsLength(TRICKY)).toBe(page.length - headerLength);
    });
});

describe(backupReason, (): void => {
    it("says when, who and what on one line", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(backupReason({ ...HEADER, what: "changed\nregular-mt" })).toBe(
            "2026-11-15 10:02 UTC, u/mod_user: changed regular-mt",
        );
    });

    it("is cut to 250 characters with an ellipsis", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const reason = backupReason({ ...HEADER, what: "x".repeat(400) });

        expect(reason).toHaveLength(250);
        expect(reason.endsWith("…")).toBe(true);
    });
});
