// Changes: the change history, the moderator changes made through the app (who, when and what), kept for the status.
// Other modules record into it through ChangeHistoryStore; src/composition/index.ts wires the adapter.

export { readLatestChanges } from "./changeHistory.js";
export {
    describeEndingReason,
    describeReplaceGroups,
    describeThreadAction,
    oldestKept,
    KEPT_CHANGES,
    KEPT_DAYS,
    keptTitle,
    lastChangeOf,
} from "./domain/changeRules.js";
export type {
    Change,
    EndingReason,
    FieldChange,
    MoveEntry,
    OwnTextEntry,
    PinAction,
    PinChange,
    PostRef,
    RecordedPost,
    ReplaceEntry,
    ReplaceSource,
    RotationEntry,
    ThreadAction,
    ThreadEntry,
} from "./domain/changeRules.js";
export type { ChangeHistoryStore } from "./ports.js";
