// Read models, pure decisions and display values for the menus. Commands are request-bound.
export { describeEndingReason, describeReplaceGroups, describeThreadAction } from "./domain/changeRules.js";
export type {
    Change,
    FieldChange,
    PinChange,
    PostRef,
    RecordedPost,
    ReplaceEntry,
    ThreadEntry,
} from "./domain/changeRules.js";
