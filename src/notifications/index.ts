// Notifications: delivers moderator alerts. It knows nothing of managed threads; callers write each alert's text.
// The composition root (src/composition/index.ts) picks the channel: adapters/modmail.ts today.

export type { AlertLatch, NotifyModerators } from "./ports.js";
export { alertOnce } from "./application/alertOnce.js";
