import { reddit, redis, scheduler } from "@devvit/web/server";
import { vi } from "vitest";
import type { Mock } from "vitest";
import type { ModeratorEntry } from "../../src/access/adapters/redditModerators.js";
import type { DevvitContext } from "../../src/composition/ports.js";
import type { ManagedPost } from "../../src/rotation/ports.js";
import { createApp } from "../../src/server/app.js";
import { USER_AGENT_HEADER } from "../../src/server/clientLayout.js";
import { TEST_APP_SLUG, TEST_SUBREDDIT_ID, TEST_SUBREDDIT_NAME } from "./devvitHarness.js";
import type { CreateModInboxConversation } from "./fakeDevvitContext.js";
import { harnessPost, harnessSubreddit } from "./harnessHighlights.js";
import { harnessComment } from "./harnessModeration.js";
import { createWiki } from "./harnessWiki.js";
import type { HarnessWiki } from "./harnessWiki.js";

type DevvitReddit = DevvitContext["reddit"];

export interface HarnessWorld {
    readonly context: DevvitContext;
    readonly createModInboxConversation: Mock<CreateModInboxConversation>;
    /** Every post the app publishes, passed through to the harness. */
    readonly submitPost: Mock<DevvitReddit["submitPost"]>;
    /** Delivers `body` to the app's route at `path` twice, as Devvit may, and returns both response statuses. */
    readonly deliverTwice: (path: string, body: Readonly<Record<string, unknown>>) => Promise<readonly number[]>;
    /**
     * Delivers `body` to the app's route at `path` once, from the client `userAgent` names (Reddit on the web unless a
     * test names another), and returns the response's status and JSON body.
     */
    readonly deliver: (path: string, body: Readonly<Record<string, unknown>>, userAgent?: string) => Promise<Delivery>;
    /** The wiki's pages, as the app left them. */
    readonly wiki: HarnessWiki;
}

/** A route's answer: its HTTP status and its JSON body. */
export type Delivery = Readonly<{ status: number; body: unknown }>;

/** The client a harness request comes from unless a test names another: Reddit on the web. */
export const WEB_USER_AGENT = "Reddit;Shreddit;not-provided";

/** One request to a route: its path, its body, and the client it comes from. */
type HarnessRequest = Readonly<{ path: string; body: Readonly<Record<string, unknown>>; userAgent: string }>;

async function deliverOnce(context: DevvitContext, { path, body, userAgent }: HarnessRequest): Promise<Delivery> {
    const response = await createApp((): DevvitContext => context).request(path, {
        method: "POST",
        body: JSON.stringify(body),
        headers: { [USER_AGENT_HEADER]: userAgent },
    });
    const responseBody: unknown = await response.json();
    return { status: response.status, body: responseBody };
}

// Reddit returns a new moderator listing for each request. Losing Posts does not remove a moderator.
export function moderatorListing(
    permissions: readonly string[],
): Readonly<{ all: () => Promise<readonly ModeratorEntry[]> }> {
    return {
        all: async (): Promise<readonly ModeratorEntry[]> =>
            await Promise.resolve([
                {
                    id: "t2_mod_user",
                    username: "mod_user",
                    moderatorInfo: { modPermissions: permissions },
                },
            ]),
    };
}

/** Who makes the requests a harness world serves, and whether they moderate its subreddit. */
export type HarnessCaller = Readonly<{ username: string | undefined; moderator: boolean }>;

const HARNESS_MODERATOR: HarnessCaller = { username: "mod_user", moderator: true };

/** The user ID a harness caller's requests carry. */
function userIdOfCaller(caller: HarnessCaller): string | undefined {
    return caller.username === undefined ? undefined : `t2_${caller.username}`;
}

/**
 * Stand-ins for the caller's name and the moderator listing, which the harness does not implement: the listing holds
 * another moderator's entry, and the caller's own, with every permission, when they moderate the subreddit.
 */
function createModerators(caller: HarnessCaller): Pick<DevvitReddit, "getCurrentUsername" | "getModerators"> {
    const userId = userIdOfCaller(caller);
    const another: ModeratorEntry = {
        id: "t2_another_moderator",
        username: "another_moderator",
        moderatorInfo: { modPermissions: ["all"] },
    };
    return {
        getCurrentUsername: async (): Promise<string | undefined> => await Promise.resolve(caller.username),
        getModerators: (): ReturnType<DevvitReddit["getModerators"]> => ({
            all: async (): Promise<readonly ModeratorEntry[]> =>
                await Promise.resolve(
                    caller.moderator && caller.username !== undefined && userId !== undefined
                        ? [
                              another,
                              { id: userId, username: caller.username, moderatorInfo: { modPermissions: ["all"] } },
                          ]
                        : [another],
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
            getCommentById: harnessComment,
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
        userId: userIdOfCaller(caller),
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
        deliver: async (
            path: string,
            body: Readonly<Record<string, unknown>>,
            userAgent: string = WEB_USER_AGENT,
        ): Promise<Delivery> => await deliverOnce(context, { path, body, userAgent }),
        wiki: wiki.read,
    };
}
