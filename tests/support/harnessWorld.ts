import { reddit, redis, scheduler } from "@devvit/web/server";
import type { WikiPageRevisionId } from "@devvit/web/server";
import type { T1 } from "@devvit/web/shared";
import { vi } from "vitest";
import type { Mock } from "vitest";
import type { DevvitContext } from "../../src/composition.js";
import type { WikiRevisionListing } from "../../src/configuration/adapters/wikiBackupPage.js";
import type { ModeratorEntry } from "../../src/moderators.js";
import type { ManagedComment, ManagedPost } from "../../src/rotation/index.js";
import { createApp } from "../../src/server/app.js";
import { TEST_APP_SLUG, TEST_SUBREDDIT_ID, TEST_SUBREDDIT_NAME } from "./devvitHarness.js";
import type { CreateModInboxConversation } from "./fakeDevvitContext.js";
import { harnessPost, harnessSubreddit } from "./harnessHighlights.js";

type DevvitReddit = DevvitContext["reddit"];

type WikiRevision = Awaited<ReturnType<DevvitReddit["getWikiPage"]>>;

type Wiki = Pick<
    DevvitReddit,
    "getWikiPage" | "getWikiPageRevisions" | "getWikiPages" | "updateWikiPage" | "updateWikiPageSettings"
>;

// The config page, and the account the app writes as.
const CONFIG_PAGE = "stickymgr/config";
const APP_ACCOUNT = "ukpol-sticky";
// A revision ID's last group is 12 digits.
const REVISION_DIGITS = 12;

export interface HarnessWorld {
    readonly context: DevvitContext;
    readonly createModInboxConversation: Mock<CreateModInboxConversation>;
    /** Every post the app publishes, passed through to the harness. */
    readonly submitPost: Mock<DevvitReddit["submitPost"]>;
    /** Delivers `body` to the app's route at `path` twice, as Devvit may, and returns both response statuses. */
    readonly deliverTwice: (path: string, body: Readonly<Record<string, unknown>>) => Promise<readonly number[]>;
    /** Delivers `body` to the app's route at `path` once, and returns the response's status and JSON body. */
    readonly deliver: (path: string, body: Readonly<Record<string, unknown>>) => Promise<Delivery>;
    /** The wiki's pages, as the app left them. */
    readonly wiki: HarnessWiki;
}

/** A route's answer: its HTTP status and its JSON body. */
export type Delivery = Readonly<{ status: number; body: unknown }>;

async function deliverOnce(
    context: DevvitContext,
    path: string,
    body: Readonly<Record<string, unknown>>,
): Promise<Delivery> {
    const response = await createApp((): DevvitContext => context).request(path, {
        method: "POST",
        body: JSON.stringify(body),
    });
    const responseBody: unknown = await response.json();
    return { status: response.status, body: responseBody };
}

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
function createWiki(wikiContent: string | undefined): Readonly<{ wiki: Wiki; read: HarnessWiki }> {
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

/** Who makes the requests a harness world serves, and whether they moderate its subreddit. */
export type HarnessCaller = Readonly<{ username: string | undefined; moderator: boolean }>;

const HARNESS_MODERATOR: HarnessCaller = { username: "mod_user", moderator: true };

/**
 * Stand-ins for the caller and the moderator listing, which the harness does not implement: the listing holds the
 * caller's own entry, with every permission, when they moderate the subreddit.
 */
function createModerators(caller: HarnessCaller): Pick<DevvitReddit, "getCurrentUsername" | "getModerators"> {
    return {
        getCurrentUsername: async (): Promise<string | undefined> => await Promise.resolve(caller.username),
        getModerators: (
            options: Readonly<{ subredditName: string; username: string }>,
        ): ReturnType<DevvitReddit["getModerators"]> => ({
            all: async (): Promise<readonly ModeratorEntry[]> =>
                await Promise.resolve(
                    caller.moderator && options.username === caller.username
                        ? [{ username: options.username, moderatorInfo: { modPermissions: ["all"] } }]
                        : [],
                ),
        }),
    };
}

/**
 * The harness's Reddit, Redis and scheduler as a request receives them, with stand-ins for the Reddit APIs the harness
 * does not implement: the wiki (see createWiki), modmail (a mock), and the caller and moderator listing (see
 * createModerators), for `caller`.
 */
export function createHarnessWorld(
    wikiContent: string | undefined,
    caller: HarnessCaller = HARNESS_MODERATOR,
): HarnessWorld {
    const createModInboxConversation = vi.fn<CreateModInboxConversation>().mockResolvedValue("conversation-id");
    const submitPost = vi
        .fn<DevvitReddit["submitPost"]>()
        .mockImplementation(
            async (options: Parameters<DevvitReddit["submitPost"]>[0]): Promise<ManagedPost> =>
                await reddit.submitPost(options),
        );
    const wiki = createWiki(wikiContent);
    const context: DevvitContext = {
        appSlug: TEST_APP_SLUG,
        reddit: {
            modMail: { createModInboxConversation },
            getCommentById: async (id: T1): Promise<ManagedComment> => await reddit.getCommentById(id),
            getPostById: harnessPost,
            getCurrentSubreddit: harnessSubreddit,
            submitPost,
            ...wiki.wiki,
            ...createModerators(caller),
        },
        redis,
        scheduler,
        subredditId: TEST_SUBREDDIT_ID,
        subredditName: TEST_SUBREDDIT_NAME,
    };

    return {
        context,
        createModInboxConversation,
        submitPost,
        deliverTwice: async (path: string, body: Readonly<Record<string, unknown>>): Promise<readonly number[]> => {
            const app = createApp((): DevvitContext => context);
            const init = { method: "POST", body: JSON.stringify(body) };
            const first = await app.request(path, init);
            const second = await app.request(path, init);
            return [first.status, second.status];
        },
        deliver: async (path: string, body: Readonly<Record<string, unknown>>): Promise<Delivery> =>
            await deliverOnce(context, path, body),
        wiki: wiki.read,
    };
}
