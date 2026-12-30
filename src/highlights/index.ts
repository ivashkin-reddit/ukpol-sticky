// Highlights: the subreddit's pinned posts, for any post. It places a post in a slot (one pin, one reorder), unpins
// posts, and carries out a moderator's "Pin to slot". Its use cases take the ports in ports.ts; src/composition/index.ts
// wires the adapter, and rotation supplies the lock of a managed thread.

export { MAX_HIGHLIGHTS } from "./limits.js";
export { slotOf } from "./domain/slotRules.js";
export { HIGHLIGHTS_OCCUPIED, placePost, unpinPost } from "./application/placement.js";
export { HighlightsBusy, withHighlightSession } from "./application/highlightSession.js";
export type { HighlightLock, HighlightSession, Highlight, Highlights, HighlightsPorts, ThreadNameOf } from "./ports.js";
export { readPinTarget, describeHighlights, pinToSlot } from "./application/pinToSlot.js";
