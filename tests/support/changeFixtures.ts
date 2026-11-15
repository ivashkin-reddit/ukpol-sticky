import type { MoveEntry, OwnTextEntry, ReplaceEntry, ThreadEntry } from "../../src/changes/index.js";

// One change history entry of each kind sub-project 5 adds, every field set; the tests vary them from here.

const OWN_TEXT_BEFORE = 1200;
const OWN_TEXT_AFTER = 1456;

export const THREAD_ENTRY: ThreadEntry = {
    kind: "thread",
    at: new Date("2026-11-15T10:02:00Z"),
    moderator: "mod_user",
    action: "changed",
    configName: "regular-mt",
    fields: [
        { field: "title", before: "Old", after: "New" },
        { field: "body", before: undefined, after: "Body" },
    ],
};

export const REPLACE_ENTRY: ReplaceEntry = {
    kind: "replace",
    at: new Date("2026-11-15T11:00:00Z"),
    moderator: "other_mod",
    source: "import",
    revisionId: "rev-7",
    added: ["wc-01"],
    changed: ["regular-mt"],
    deleted: ["old-mt"],
    paused: ["quiet-mt"],
    resumed: ["back-mt"],
};

export const MOVE_ENTRY: MoveEntry = { kind: "move", at: new Date("2026-11-15T12:00:00Z"), revisionId: "rev-9" };

export const OWN_TEXT_ENTRY: OwnTextEntry = {
    kind: "ownText",
    at: new Date("2026-11-15T13:00:00Z"),
    moderator: "mod_user",
    configName: "regular-mt",
    post: { id: "t3_live", title: "Regular megathread" },
    lengthBefore: OWN_TEXT_BEFORE,
    lengthAfter: OWN_TEXT_AFTER,
};
