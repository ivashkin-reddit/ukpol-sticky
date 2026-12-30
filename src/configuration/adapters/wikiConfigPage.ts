import type { WikiPagePermissionLevel } from "@devvit/web/server";
import { failureKind } from "../../diagnostics/index.js";
import type { SubredditNamePort } from "../../platform/index.js";
import { CONFIG_PAGE } from "../domain/threadConfig.js";
import type { ConfigPage, ConfigPageRevision } from "../ports.js";
import { MODS_ONLY } from "./wikiPermissions.js";

export type WikiConfigPageContext = SubredditNamePort &
    Readonly<{
        reddit: Readonly<{
            getWikiPage: (
                subredditName: string,
                page: string,
            ) => Promise<
                Readonly<{
                    content: string;
                    revisionId: string;
                    revisionAuthor?: Readonly<{ username: string }> | undefined;
                }>
            >;
            getWikiPages: (subredditName: string) => Promise<readonly string[]>;
            updateWikiPage: (
                options: Readonly<{ content: string; page: string; reason: string; subredditName: string }>,
            ) => Promise<unknown>;
            updateWikiPageSettings: (
                options: Readonly<{
                    listed: boolean;
                    page: string;
                    permLevel: WikiPagePermissionLevel;
                    subredditName: string;
                }>,
            ) => Promise<unknown>;
        }>;
    }>;

async function readRevision(context: WikiConfigPageContext): Promise<ConfigPageRevision | undefined> {
    const { subredditName } = context;
    try {
        const page = await context.reddit.getWikiPage(subredditName, CONFIG_PAGE);
        const revision = { content: page.content, revisionId: page.revisionId };
        return page.revisionAuthor === undefined ? revision : { ...revision, authorName: page.revisionAuthor.username };
    } catch (error: unknown) {
        console.error(
            `Could not read the config page ${CONFIG_PAGE} in r/${subredditName}, so its revision is not applied:`,
            failureKind(error),
        );
        return undefined;
    }
}

async function exists(context: WikiConfigPageContext): Promise<boolean> {
    return (await context.reddit.getWikiPages(context.subredditName)).includes(CONFIG_PAGE);
}

/** The notice replaces the page's content; the page stays editable by moderators only, as it was installed. */
async function writeNotice(context: WikiConfigPageContext, content: string, reason: string): Promise<void> {
    const { subredditName } = context;
    await context.reddit.updateWikiPageSettings({
        subredditName,
        page: CONFIG_PAGE,
        permLevel: MODS_ONLY,
        listed: true,
    });
    await context.reddit.updateWikiPage({ subredditName, page: CONFIG_PAGE, content, reason });
}

/** The config page as a page on the subreddit's wiki. */
export function wikiConfigPage(context: WikiConfigPageContext): ConfigPage {
    return {
        exists: async (): Promise<boolean> => await exists(context),
        read: async (): Promise<ConfigPageRevision | undefined> => await readRevision(context),
        writeNotice: async (content: string, reason: string): Promise<void> => {
            await writeNotice(context, content, reason);
        },
    };
}
