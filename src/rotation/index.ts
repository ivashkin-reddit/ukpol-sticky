// Rotation: keeps each managed thread's live post current, publishing, rotating and retiring live posts on their
// schedules and at their comment caps, and describes each thread config's state for the status. Its use cases take the
// ports in ports.ts; src/composition/index.ts wires the adapters.

export type { RotationPorts } from "./ports.js";
export { checkRefreshes, recordRefreshCheckRun } from "./application/scheduling/refreshCheck.js";
export { migrateRefreshRecords } from "./application/scheduling/refreshRecordsMigration.js";
export {
    getRefreshStatus,
    requestEveryThreadRefresh,
    scheduleEveryThreadRefresh,
    startRefreshCheck,
    pauseRefreshes,
} from "./application/scheduling/refreshSchedule.js";
export { dropOwnText, forgetDeletedThreads, requestRefreshOf } from "./application/scheduling/threadRefreshes.js";
export { findManagingThread, holdLivePostLock } from "./application/management/managedPosts.js";
export { readLivePost, setOwnText } from "./application/management/ownText.js";
export type { LivePostView } from "./application/management/ownText.js";
export { endThenDelete, endThreadNow, rotateThreadNow } from "./application/management/lifecycle.js";
export { forgetDeletedPost } from "./application/cleanup/deletions.js";
export { refreshThreadConfig, rotateIfCapReached } from "./application/rotation.js";
export type { NewComment } from "./application/rotation.js";
export { findLivePostLink } from "./application/status/livePostLink.js";
export { getThreadStatuses } from "./application/status/threadStatus.js";
export {
    matchesLivePost,
    pendingWriteNames,
    pendingReviews,
    threadsInProgress,
} from "./application/status/recoveryStatus.js";
export { reconcileWrite } from "./application/management/reconcileWrite.js";
export { heldUntil } from "./application/readPublicationWindow.js";
export { cleanDeleted, maintainHistory } from "./application/cleanup/historyMaintenance.js";
export { preview } from "./application/status/preview.js";
export type { Preview } from "./application/status/preview.js";
