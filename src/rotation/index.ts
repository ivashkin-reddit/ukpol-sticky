// Rotation: keeps each managed thread's live post current, publishing, rotating and retiring live posts on their
// schedules and at their comment caps, and describes each thread config's state for the status. Its use cases take the
// ports in ports.ts; src/composition/index.ts wires the adapters.

export type { CheckFinding, NextRefreshReason } from "./domain/refreshRules.js";
export type { AttentionReason } from "./domain/statusRules.js";
export type {
    AppliedThreadConfigs,
    Ending,
    Handover,
    LastRefresh,
    LivePosts,
    LoadThreadConfigs,
    ManagedComment,
    ManagedPost,
    OwnTextRecord,
    PendingRefresh,
    PublicationWindow,
    PendingWrite,
    WriteJournal,
    Posts,
    RefreshCheckRuns,
    RefreshJobs,
    RefreshStatus,
    RefreshStatusStore,
    RetiredRefreshRecords,
    RotationPorts,
    ThreadConfigChanges,
    ScheduledRefresh,
    ThreadLocks,
} from "./ports.js";
export { checkRefreshes, recordRefreshCheckRun } from "./scheduling/refreshCheck.js";
export { migrateRefreshRecords } from "./scheduling/refreshRecordsMigration.js";
export {
    getRefreshStatus,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
    stopRefreshing,
} from "./scheduling/refreshSchedule.js";
export { dropOwnText, forgetDeletedThreads, requestRefreshOf } from "./scheduling/threadRefreshes.js";
export { findManagingThread, holdLivePostLock } from "./management/managedPosts.js";
export { readLivePost, setOwnText } from "./management/ownText.js";
export type { LivePostView, OwnTextOutcome, OwnTextRequest } from "./management/ownText.js";
export type { ManagingThread } from "./management/managedPosts.js";
export { endThenDelete, endThreadNow, rotateThreadNow } from "./management/lifecycle.js";
export type {
    EndNowOutcome,
    EndNowRequest,
    EndThenDeleteOutcome,
    EndThenDeleteRequest,
    RotateNowOutcome,
    RotateNowRequest,
    UnsavedChange,
} from "./management/lifecycle.js";
export { forgetDeletedPost } from "./cleanup/deletions.js";
export { refreshThreadConfig, rotateIfCapReached } from "./rotation.js";
export type { NewComment } from "./rotation.js";
export { findLivePostLink } from "./status/livePostLink.js";
export type { LivePostLink } from "./status/livePostLink.js";
export type { HourlyCheckStatus } from "./status/statusSnapshot.js";
export { getThreadStatuses, needsAttention } from "./status/threadStatus.js";
export type { LivePostStatus, ReadableThreadStatus, ThreadStatus, ThreadStatuses } from "./status/threadStatus.js";

export { pendingWriteNames, pendingReviews, threadsInProgress } from "./status/recoveryStatus.js";
export type { WriteReview } from "./status/recoveryStatus.js";
export { reconcileWrite } from "./management/reconcileWrite.js";

export { heldUntil } from "./publication/publicationWindow.js";

export { cleanDeleted, maintainHistory } from "./cleanup/historyMaintenance.js";

export { preview, upcoming } from "./status/preview.js";
export type { Preview } from "./status/preview.js";
