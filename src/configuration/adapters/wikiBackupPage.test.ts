import { describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import type { FakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { wikiBackupPage } from "./wikiBackupPage.js";
import type { WikiRevisionListing } from "./wikiBackupPage.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const REVISION_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const EARLIER_REVISION_ID = "1f8fad5b-d9cb-469f-a165-70867728950e";
const MODS_ONLY = 2;

/** A fake context whose wiki has the backup page when `exists`. */
function contextWithPage(exists: boolean): FakeDevvitContext {
    const fakes = createFakeDevvitContext();
    fakes.reddit.getWikiPages.mockResolvedValue(
        exists ? ["stickymgr/config", "stickymgr/backup"] : ["stickymgr/config"],
    );
    return fakes;
}

/** A revision listing holding `revisions`, and its `get`. */
function listingOf(
    revisions: Awaited<ReturnType<WikiRevisionListing["get"]>>,
): Readonly<{ get: Mock<WikiRevisionListing["get"]>; listing: WikiRevisionListing }> {
    const get = vi.fn<WikiRevisionListing["get"]>().mockResolvedValue(revisions);
    return { get, listing: { get } };
}

describe("wikiBackupPage().write", (): void => {
    it(
        "creates a missing page with its first line, makes it mod-only and listed, then writes the content",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { context, reddit } = contextWithPage(false);

            await wikiBackupPage(context).write("the content", "the reason");

            expect(reddit.updateWikiPage.mock.calls).toStrictEqual([
                [
                    {
                        subredditName: "testsub",
                        page: "stickymgr/backup",
                        content: "# Sticky Manager's backup of its thread configs.",
                        reason: "Backup page setup only (no settings)",
                    },
                ],
                [{ subredditName: "testsub", page: "stickymgr/backup", content: "the content", reason: "the reason" }],
            ]);
            expect(reddit.updateWikiPageSettings).toHaveBeenCalledExactlyOnceWith({
                subredditName: "testsub",
                page: "stickymgr/backup",
                permLevel: MODS_ONLY,
                listed: true,
            });
            // The first line goes in before the settings, and the content after them.
            expect(reddit.updateWikiPage).toHaveBeenCalledBefore(reddit.updateWikiPageSettings);
            expect(reddit.updateWikiPageSettings.mock.invocationCallOrder[0]).toBeLessThan(
                reddit.updateWikiPage.mock.invocationCallOrder[1] ?? 0,
            );
        },
    );

    it("makes an existing page mod-only again before writing to it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { context, reddit } = contextWithPage(true);

        await wikiBackupPage(context).write("the content", "the reason");

        expect(reddit.updateWikiPageSettings).toHaveBeenCalledBefore(reddit.updateWikiPage);
        expect(reddit.updateWikiPage).toHaveBeenCalledExactlyOnceWith({
            subredditName: "testsub",
            page: "stickymgr/backup",
            content: "the content",
            reason: "the reason",
        });
    });
});

describe("wikiBackupPage().read", (): void => {
    it(
        "reads no revision from a page that does not exist, without asking for it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { context, reddit } = contextWithPage(false);

            await expect(wikiBackupPage(context).read()).resolves.toBeUndefined();
            expect(reddit.getWikiPage).not.toHaveBeenCalled();
        },
    );

    it("reads the latest revision, or the one asked for", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { context, reddit } = contextWithPage(true);
        reddit.getWikiPage.mockResolvedValue({ content: "the content", revisionId: REVISION_ID });

        await expect(wikiBackupPage(context).read()).resolves.toStrictEqual({
            content: "the content",
            revisionId: REVISION_ID,
            authorName: undefined,
        });

        await wikiBackupPage(context).read(EARLIER_REVISION_ID);

        expect(reddit.getWikiPage.mock.calls).toStrictEqual([
            ["testsub", "stickymgr/backup", undefined],
            ["testsub", "stickymgr/backup", { revisionId: EARLIER_REVISION_ID }],
        ]);
    });

    it.for(["../stickymgr/config", "", "0f8fad5b"])(
        "reads no revision for %j, which cannot be a revision ID, without asking Reddit",
        TEST_OPTIONS,
        async (revisionId: string): Promise<void> => {
            expect.assertions(2);

            const { context, reddit } = contextWithPage(true);

            await expect(wikiBackupPage(context).read(revisionId)).resolves.toBeUndefined();
            expect(reddit.getWikiPage).not.toHaveBeenCalled();
        },
    );
});

describe("wikiBackupPage().revisions", (): void => {
    it("lists the page's latest revisions, newest first, by ID and reason", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { context, reddit } = contextWithPage(true);
        const { get, listing } = listingOf([
            { id: REVISION_ID, reason: "2026-11-15 10:02 UTC, u/mod_user: added wc-01" },
            { id: EARLIER_REVISION_ID, reason: "2026-11-14 09:00 UTC, Sticky Manager: moved" },
        ]);
        reddit.getWikiPageRevisions.mockReturnValue(listing);

        await expect(wikiBackupPage(context).revisions(25)).resolves.toStrictEqual([
            { revisionId: REVISION_ID, reason: "2026-11-15 10:02 UTC, u/mod_user: added wc-01" },
            { revisionId: EARLIER_REVISION_ID, reason: "2026-11-14 09:00 UTC, Sticky Manager: moved" },
        ]);
        expect([reddit.getWikiPageRevisions.mock.lastCall, get.mock.lastCall]).toStrictEqual([
            [{ subredditName: "testsub", page: "stickymgr/backup", limit: 25 }],
            [25],
        ]);
    });

    it("lists none for a page that does not exist", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { context, reddit } = contextWithPage(false);

        await expect(wikiBackupPage(context).revisions(25)).resolves.toStrictEqual([]);
        expect(reddit.getWikiPageRevisions).not.toHaveBeenCalled();
    });
});
