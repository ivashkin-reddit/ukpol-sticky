import type { ThreadsContext } from "./menus.js";

type Access = Pick<ThreadsContext, "subredditName" | "authoriseManager">;
export type ThreadReads = Pick<ThreadsContext, "readForManagement" | "pendingReviews" | "readLivePost">;
type Common = Access & ThreadReads;
export type RecoveryReads = Pick<ThreadsContext, "inspectRecovery" | "listBackupRevisions">;
export type WriteReviewContext = Pick<ThreadsContext, "pendingReviews" | "reconcileWrite" | "appSlug" | "subredditId">;
export type PauseContext = Pick<ThreadsContext, "pauseRunning">;
export type RotationReads = ThreadReads & Pick<ThreadsContext, "heldUntil">;

function access({ subredditName, authoriseManager }: ThreadsContext): Access {
    return { subredditName, authoriseManager };
}
function common(operations: ThreadsContext): Common {
    const { readForManagement, pendingReviews, readLivePost } = operations;
    return { ...access(operations), readForManagement, pendingReviews, readLivePost };
}

export const threadForms = {
    menu: (operations: ThreadsContext): Common & Pick<ThreadsContext, "inspectRecovery" | "listBackupRevisions"> => {
        const { inspectRecovery, listBackupRevisions } = operations;
        return { ...common(operations), inspectRecovery, listBackupRevisions };
    },
    manage: (
        operations: ThreadsContext,
    ): Common &
        Pick<
            ThreadsContext,
            "listBackupRevisions" | "inspectRecovery" | "pauseRunning" | "reconcileWrite" | "appSlug" | "subredditId"
        > => {
        const { listBackupRevisions, inspectRecovery, pauseRunning, reconcileWrite, appSlug, subredditId } = operations;
        return {
            ...common(operations),
            listBackupRevisions,
            inspectRecovery,
            pauseRunning,
            reconcileWrite,
            appSlug,
            subredditId,
        };
    },
    edit: (operations: ThreadsContext): Common & Pick<ThreadsContext, "saveOrReview" | "heldUntil"> => {
        const { saveOrReview, heldUntil } = operations;
        return { ...common(operations), saveOrReview, heldUntil };
    },
    text: (operations: ThreadsContext): Common & Pick<ThreadsContext, "editText"> => {
        const { editText } = operations;
        return { ...common(operations), editText };
    },
    ownText: (operations: ThreadsContext): Common & Pick<ThreadsContext, "setOwnText"> => {
        const { setOwnText } = operations;
        return { ...common(operations), setOwnText };
    },
    deletion: (operations: ThreadsContext): Common & Pick<ThreadsContext, "deleteThread" | "endThenDelete"> => {
        const { deleteThread, endThenDelete } = operations;
        return { ...common(operations), deleteThread, endThenDelete };
    },
    end: (operations: ThreadsContext): Common & Pick<ThreadsContext, "endThreadNow"> => {
        const { endThreadNow } = operations;
        return { ...common(operations), endThreadNow };
    },
    rotate: (operations: ThreadsContext): Common & Pick<ThreadsContext, "rotateThreadNow" | "heldUntil"> => {
        const { rotateThreadNow, heldUntil } = operations;
        return { ...common(operations), rotateThreadNow, heldUntil };
    },
    add: (
        operations: ThreadsContext,
    ): Common & Pick<ThreadsContext, "saveOrReview" | "inspectRecovery" | "listBackupRevisions"> => {
        const { saveOrReview, inspectRecovery, listBackupRevisions } = operations;
        return { ...common(operations), saveOrReview, inspectRecovery, listBackupRevisions };
    },
    imports: (
        operations: ThreadsContext,
    ): Access & Pick<ThreadsContext, "listBackupRevisions" | "reviewImport" | "confirmImport"> => {
        const { listBackupRevisions, reviewImport, confirmImport } = operations;
        return { ...access(operations), listBackupRevisions, reviewImport, confirmImport };
    },
};
export type ThreadFormContext<T extends keyof typeof threadForms> = ReturnType<(typeof threadForms)[T]>;
