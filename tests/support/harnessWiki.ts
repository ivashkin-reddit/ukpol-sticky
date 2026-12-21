import type { WikiPageRevisionId } from "@devvit/web/server";
import type { DevvitContext } from "../../src/composition/index.js";
import type { WikiRevisionListing } from "../../src/configuration/adapters/wikiBackupPage.js";

// The subreddit wiki, which Devvit's harness does not implement, as an in-memory stand-in that keeps every revision.

type DevvitReddit = DevvitContext["reddit"];

type WikiRevision = Awaited<ReturnType<DevvitReddit["getWikiPage"]>>;

export type Wiki = Pick<
    DevvitReddit,
    "getWikiPage" | "getWikiPageRevisions" | "getWikiPages" | "updateWikiPage" | "updateWikiPageSettings"
>;

// The config page, and the account the app writes as.
const CONFIG_PAGE = "stickymgr/config";
const APP_ACCOUNT = "ukpol-sticky";
// A revision ID's last group is 12 digits.
const REVISION_DIGITS = 12;

/** A revision ID of the shape Reddit gives, numbered from 1 in the order a harness wiki writes revisions. */
export function harnessRevisionId(index: number): WikiPageRevisionId {
    return `00000000-0000-4000-8000-${String(index).padStart(REVISION_DIGITS, "0")}`;
}

/** One revision of a page on the harness's wiki. */
export interface HarnessRevision {
    readonly revisionId: WikiPageRevisionId;
    readonly content: string;
    readonly reason: string;
    readonly author: string;
}

/** A page's settings as last set. */
export type HarnessPageSettings = Readonly<{ permLevel: number; listed: boolean }>;

/** What a test reads back from the harness's wiki, and writes to it as a moderator would. */
export interface HarnessWiki {
    /** The page's revisions, oldest first; none for a page that does not exist. */
    readonly revisions: (page: string) => readonly HarnessRevision[];
    readonly settings: (page: string) => HarnessPageSettings | undefined;
    /** Writes `content` to the page as a new revision by `author`, with `reason`. */
    readonly write: (page: string, content: string, revision: Readonly<{ author: string; reason: string }>) => void;
}

/** The harness wiki's pages, each keeping its revisions, oldest first. */
interface HarnessPages {
    readonly add: (page: string, revision: Omit<HarnessRevision, "revisionId">) => HarnessRevision;
    /** The latest revision of the page, or the one named; throws, as Reddit does, for one that does not exist. */
    readonly find: (page: string, revisionId: string | undefined) => HarnessRevision;
    readonly revisions: (page: string) => readonly HarnessRevision[];
    readonly names: () => readonly string[];
}

function createPages(): HarnessPages {
    const pages = new Map<string, readonly HarnessRevision[]>();
    const written = { count: 0 };
    const revisions = (page: string): readonly HarnessRevision[] => pages.get(page) ?? [];
    return {
        add: (page: string, revision: Omit<HarnessRevision, "revisionId">): HarnessRevision => {
            written.count += 1;
            const added = { ...revision, revisionId: harnessRevisionId(written.count) };
            pages.set(page, [...revisions(page), added]);
            return added;
        },
        find: (page: string, revisionId: string | undefined): HarnessRevision => {
            const found =
                revisionId === undefined
                    ? revisions(page).at(-1)
                    : revisions(page).find((revision: HarnessRevision): boolean => revision.revisionId === revisionId);
            if (found === undefined) {
                throw new Error(`The wiki page ${page} has no such revision.`);
            }

            return found;
        },
        revisions,
        names: (): readonly string[] => [...pages.keys()],
    };
}

/** A page's revisions as Devvit lists them: the first `count`, newest first. */
function listingOf(revisions: readonly HarnessRevision[]): WikiRevisionListing {
    return {
        get: async (count: number): Promise<readonly Readonly<{ id: string; reason: string }>[]> =>
            await Promise.resolve(
                revisions
                    .toReversed()
                    .slice(0, count)
                    .map((revision: HarnessRevision): Readonly<{ id: string; reason: string }> => ({
                        id: revision.revisionId,
                        reason: revision.reason,
                    })),
            ),
    };
}

/** What a test reads of the wiki's `pages` and their settings, and a moderator's writes to them. */
function readerOf(pages: HarnessPages, settingsOf: (page: string) => HarnessPageSettings | undefined): HarnessWiki {
    return {
        revisions: pages.revisions,
        settings: settingsOf,
        write: (page: string, content: string, revision: Readonly<{ author: string; reason: string }>): void => {
            pages.add(page, { content, ...revision });
        },
    };
}

/**
 * A stand-in for the subreddit wiki, which the harness does not implement: pages that keep every revision, as Reddit's
 * wiki does, starting with the config page holding `wikiContent` (absent when undefined), written by mod_user. The
 * app's writes are by the app account.
 */
export function createWiki(wikiContent: string | undefined): Readonly<{ wiki: Wiki; read: HarnessWiki }> {
    const pages = createPages();
    const settings = new Map<string, HarnessPageSettings>();
    if (wikiContent !== undefined) {
        pages.add(CONFIG_PAGE, { content: wikiContent, reason: "", author: "mod_user" });
    }

    const wiki: Wiki = {
        getWikiPage: async (
            _subredditName: string,
            page: string,
            options?: Readonly<{ revisionId?: WikiPageRevisionId }>,
        ): Promise<WikiRevision> => {
            const revision = pages.find(page, options?.revisionId);
            return await Promise.resolve({
                content: revision.content,
                revisionId: revision.revisionId,
                revisionAuthor: { username: revision.author },
            });
        },
        getWikiPages: async (): Promise<readonly string[]> => await Promise.resolve(pages.names()),
        getWikiPageRevisions: (options: Readonly<{ page: string }>): WikiRevisionListing =>
            listingOf(pages.revisions(options.page)),
        updateWikiPage: async (
            options: Readonly<{ content: string; page: string; reason?: string; subredditName: string }>,
        ): Promise<unknown> =>
            await Promise.resolve(
                pages.add(options.page, {
                    content: options.content,
                    reason: options.reason ?? "",
                    author: APP_ACCOUNT,
                }),
            ),
        updateWikiPageSettings: async (
            options: Parameters<DevvitReddit["updateWikiPageSettings"]>[0],
        ): Promise<unknown> => {
            const pageSettings = { permLevel: options.permLevel, listed: options.listed };
            settings.set(options.page, pageSettings);
            return await Promise.resolve(pageSettings);
        },
    };
    return {
        wiki,
        read: readerOf(pages, (page: string): HarnessPageSettings | undefined => settings.get(page)),
    };
}
