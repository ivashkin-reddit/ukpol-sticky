// Read models, pure decisions and display values for the menus. Commands are request-bound.
export { HIGHLIGHT_LABELS, isHighlightLabel, labelName } from "./domain/labels.js";
export type { HighlightLabel } from "./domain/labels.js";
export { MAX_HIGHLIGHTS } from "./limits.js";
export { OLD_REDDIT_SLOTS } from "./domain/slotRules.js";
export type { HighlightEntry, HighlightsView, PinOutcome } from "./application/pinToSlot.js";
