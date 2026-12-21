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
export { checkRefreshes, recordRefreshCheckRun } from "./refreshCheck.js";
export { migrateRefreshRecords } from "./refreshRecordsMigration.js";
export {
    getRefreshStatus,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
    stopRefreshing,
} from "./refreshSchedule.js";
export { dropOwnText, forgetDeletedThreads, requestRefreshOf } from "./threadRefreshes.js";
export { findManagingThread, holdLivePostLock } from "./managedPosts.js";
export { readLivePost, setOwnText } from "./ownText.js";
export type { LivePostView, OwnTextOutcome, OwnTextRequest } from "./ownText.js";
export type { ManagingThread } from "./managedPosts.js";
export { endThenDelete, endThreadNow, rotateThreadNow } from "./lifecycle.js";
export type {
    EndNowOutcome,
    EndNowRequest,
    EndThenDeleteOutcome,
    EndThenDeleteRequest,
    RotateNowOutcome,
    RotateNowRequest,
    UnsavedChange,
} from "./lifecycle.js";
export { forgetDeletedPost, refreshThreadConfig, rotateIfCapReached } from "./rotation.js";
export type { NewComment } from "./rotation.js";
export { findLivePostLink } from "./livePostLink.js";
export type { LivePostLink } from "./livePostLink.js";
export { getThreadStatuses, needsAttention } from "./threadStatus.js";
export type {
    CheckRunsRecord,
    HourlyCheckStatus,
    LivePostStatus,
    ReadableThreadStatus,
    StatusPorts,
    ThreadStatus,
    ThreadStatuses,
} from "./threadStatus.js";

export { pendingReviews, threadsInProgress } from "./recoveryStatus.js";
export type { WriteReview } from "./recoveryStatus.js";
export { reconcileWrite } from "./reconcileWrite.js";

export { heldUntil } from "./publicationWindow.js";

export { cleanDeleted, maintainHistory } from "./historyMaintenance.js";

export { preview, upcoming } from "./preview.js";
export type { Preview } from "./preview.js";
