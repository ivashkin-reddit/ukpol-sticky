import { bindEvents, bindJobs } from "../composition/index.js";
import type { RotationContext } from "../composition/index.js";

type NewComment = Parameters<ReturnType<typeof bindEvents>["comment"]>[0];
// Trigger events are protobuf messages, whose string fields default to "" and number fields to 0, so an empty string or
// a 0 count means the field is missing.

export type CommentCreateEvent = Readonly<{
    author?: Readonly<{ name: string }> | undefined;
    post?: Readonly<{ id: string; numComments?: number | undefined }> | undefined;
}>;

export type PostDeleteEvent = Readonly<{ postId?: string | undefined }>;

/** A refresh job's thread config; absent for a job scheduled before refreshes were per thread config. */
export type RefreshJobEvent = NonNullable<RotationContext["currentRefresh"]>;

/** The new comment, or undefined when it cannot count towards a comment cap. */
function getCountedComment(event: CommentCreateEvent, appSlug: string): NewComment | undefined {
    const postId = event.post?.id ?? "";
    if (postId === "") {
        console.warn("Ignoring a CommentCreate event without a post ID.");
        return undefined;
    }

    // The app's own comments (end notes on retiring live posts) never count towards a comment cap.
    return event.author?.name === appSlug ? undefined : { postId, reportedComments: event.post?.numComments ?? 0 };
}

export async function onCommentCreate(
    event: CommentCreateEvent,
    context: RotationContext & Readonly<{ appSlug: string }>,
): Promise<void> {
    const comment = getCountedComment(event, context.appSlug);
    if (comment !== undefined) {
        await bindEvents(context).comment(comment);
    }
}

export async function onPostDelete(event: PostDeleteEvent, context: RotationContext): Promise<void> {
    const postId = event.postId ?? "";
    if (postId === "") {
        console.warn("Ignoring a PostDelete event without a post ID.");
        return;
    }

    await bindEvents(context).deleted(postId);
}
export async function onCommentDelete(id: string | undefined, context: RotationContext): Promise<void> {
    if (id?.startsWith("t1_") === true) {
        await bindEvents(context).deleted(id);
    }
}

export async function onAppInstall(_event: unknown, context: RotationContext): Promise<void> {
    await bindJobs(context).install();
}

export async function onAppUpgrade(_event: unknown, context: RotationContext): Promise<void> {
    await bindJobs(context).upgrade();
}

export async function onRefreshJob(event: RefreshJobEvent, context: RotationContext): Promise<void> {
    await bindJobs({ ...context, currentRefresh: event }).refresh(event.configName);
}

export async function onBackupJob(_event: unknown, context: RotationContext): Promise<void> {
    await bindJobs(context).backup();
}

export async function onRefreshCheck(_event: unknown, context: RotationContext): Promise<void> {
    await bindJobs(context).hourly();
}
