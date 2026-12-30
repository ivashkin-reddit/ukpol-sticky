import type { WikiPagePermissionLevel, WikiPageRevisionId } from "@devvit/web/server";
import type { SubredditNamePort } from "../../platform/index.js";
import { BACKUP_PAGE, BACKUP_SIGNATURE } from "../codecs/backupFormat.js";
import type { BackupPage, BackupRevision, PageRevision } from "../ports.js";
import { MODS_ONLY } from "./wikiPermissions.js";

// Both fields are written before Reddit confirms mod-only access. The real reason can name a private draft.
const SETUP_REASON = "Backup page setup only (no settings)";
// Reddit's wiki revision IDs are UUIDs; anything else names no revision.
const REVISION_ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iv;

/** A listing of a page's revisions, as Devvit returns it: its first `count` revisions, newest first. */
export interface WikiRevisionListing {
    readonly get: (count: number) => Promise<readonly Readonly<{ id: string; reason: string }>[]>;
}

export type WikiBackupPageContext = SubredditNamePort &
    Readonly<{
        reddit: Readonly<{
            getWikiPage: (
                subredditName: string,
                page: string,
                options?: Readonly<{ revisionId?: WikiPageRevisionId }>,
            ) => Promise<
                Readonly<{
                    content: string;
                    revisionId: string;
                    revisionAuthor?: Readonly<{ username: string }> | undefined;
                }>
            >;
            getWikiPages: (subredditName: string) => Promise<readonly string[]>;
            getWikiPageRevisions: (
                options: Readonly<{ subredditName: string; page: string; limit: number }>,
            ) => WikiRevisionListing;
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

/** Whether `value`, as a form sent it, can be a wiki revision ID. */
function isRevisionId(value: string): value is WikiPageRevisionId {
    return REVISION_ID.test(value);
}

async function exists(context: WikiBackupPageContext): Promise<boolean> {
    return (await context.reddit.getWikiPages(context.subredditName)).includes(BACKUP_PAGE);
}

async function makeModsOnly(context: WikiBackupPageContext): Promise<void> {
    await context.reddit.updateWikiPageSettings({
        subredditName: context.subredditName,
        page: BACKUP_PAGE,
        permLevel: MODS_ONLY,
        listed: true,
    });
}

async function write(context: WikiBackupPageContext, content: string, reason: string): Promise<void> {
    const { subredditName } = context;
    if (!(await exists(context))) {
        await context.reddit.updateWikiPage({
            subredditName,
            page: BACKUP_PAGE,
            content: BACKUP_SIGNATURE,
            reason: SETUP_REASON,
        });
    }

    // Before every write: a moderator may have changed the page's settings since the last one.
    await makeModsOnly(context);
    await context.reddit.updateWikiPage({ subredditName, page: BACKUP_PAGE, content, reason });
}

async function read(context: WikiBackupPageContext, revisionId: string | undefined): Promise<PageRevision | undefined> {
    if (revisionId !== undefined && !isRevisionId(revisionId)) {
        return undefined;
    }

    // Absence is read from the wiki's page list, never inferred from a failed read.
    if (!(await exists(context))) {
        return undefined;
    }

    const page = await context.reddit.getWikiPage(
        context.subredditName,
        BACKUP_PAGE,
        revisionId === undefined ? undefined : { revisionId },
    );
    return { content: page.content, revisionId: page.revisionId, authorName: page.revisionAuthor?.username };
}

async function listRevisions(context: WikiBackupPageContext, limit: number): Promise<readonly BackupRevision[]> {
    if (!(await exists(context))) {
        return [];
    }

    const revisions = await context.reddit
        .getWikiPageRevisions({ subredditName: context.subredditName, page: BACKUP_PAGE, limit })
        .get(limit);
    return revisions.map((revision: Readonly<{ id: string; reason: string }>): BackupRevision => ({
        revisionId: revision.id,
        reason: revision.reason,
    }));
}

/** The backup page on the subreddit's wiki: written mod-only, read at a revision, its revisions listed. */
export function wikiBackupPage(context: WikiBackupPageContext): BackupPage {
    return {
        write: async (content: string, reason: string): Promise<void> => {
            await write(context, content, reason);
        },
        read: async (revisionId?: string): Promise<PageRevision | undefined> => await read(context, revisionId),
        revisions: async (limit: number): Promise<readonly BackupRevision[]> => await listRevisions(context, limit),
    };
}
