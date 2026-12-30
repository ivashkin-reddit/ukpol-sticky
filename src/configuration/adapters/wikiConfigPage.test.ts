import { describe, expect, it } from "vitest";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import { wikiConfigPage } from "./wikiConfigPage.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const MODS_ONLY = 2;

describe("wikiConfigPage().read", (): void => {
    it("reads the config page's current revision", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeDevvitContext("testsub");
        fakes.reddit.getWikiPage.mockResolvedValue({ content: "name: x", revisionId: "rev-2" });

        await expect(wikiConfigPage(fakes.context).read()).resolves.toStrictEqual({
            content: "name: x",
            revisionId: "rev-2",
        });
        expect(fakes.reddit.getWikiPage).toHaveBeenCalledExactlyOnceWith("testsub", "stickymgr/config");
    });

    it("reads who saved the revision, when Reddit says", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeDevvitContext("testsub");
        fakes.reddit.getWikiPage.mockResolvedValue({
            content: "name: x",
            revisionId: "rev-2",
            revisionAuthor: { username: "author_mod" },
        });

        await expect(wikiConfigPage(fakes.context).read()).resolves.toStrictEqual({
            content: "name: x",
            revisionId: "rev-2",
            authorName: "author_mod",
        });
    });

    it("logs and reads nothing when the page cannot be fetched", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const errorSpy = silenceConsole("error");
        const fakes = createFakeDevvitContext("testsub");
        const pageError = new Error("wiki unavailable");
        fakes.reddit.getWikiPage.mockRejectedValue(pageError);

        await expect(wikiConfigPage(fakes.context).read()).resolves.toBeUndefined();
        expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
            "Could not read the config page stickymgr/config in r/testsub, so its revision is not applied:",
            "unexpected failure",
        );
    });
});

describe("wikiConfigPage().exists", (): void => {
    it.for<readonly [string, readonly string[], boolean]>([
        ["a wiki with the page", ["index", "stickymgr/config"], true],
        ["a wiki without it", ["index"], false],
    ])("reads %s from the wiki's page list", TEST_OPTIONS, async ([, pages, exists]): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeDevvitContext("testsub");
        fakes.reddit.getWikiPages.mockResolvedValue(pages);

        await expect(wikiConfigPage(fakes.context).exists()).resolves.toBe(exists);
    });
});

describe("wikiConfigPage().writeNotice", (): void => {
    it("keeps the page mod-only, then writes the notice with its reason", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const fakes = createFakeDevvitContext("testsub");

        await wikiConfigPage(fakes.context).writeNotice("the notice", "the reason");

        expect(fakes.reddit.updateWikiPageSettings).toHaveBeenCalledExactlyOnceWith({
            subredditName: "testsub",
            page: "stickymgr/config",
            permLevel: MODS_ONLY,
            listed: true,
        });
        expect(fakes.reddit.updateWikiPage).toHaveBeenCalledExactlyOnceWith({
            subredditName: "testsub",
            page: "stickymgr/config",
            content: "the notice",
            reason: "the reason",
        });
        expect(fakes.reddit.updateWikiPageSettings).toHaveBeenCalledBefore(fakes.reddit.updateWikiPage);
    });
});
