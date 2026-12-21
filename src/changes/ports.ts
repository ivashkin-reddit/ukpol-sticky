import type { Change } from "./domain/changeRules.js";

// What the changes use cases need from outside the module. Adapters (adapters/) implement these, and the composition
// root (src/composition/index.ts) wires them.

/** Where the change history is kept. Adding a change also drops those no longer kept. */
export interface ChangeHistoryStore {
    readonly prune: (now: Date) => Promise<void>;
    readonly queueCleanup: (id: string) => Promise<void>;
    readonly pendingCleanup: () => Promise<readonly string[]>;
    readonly cleaned: (id: string) => Promise<void>;
    readonly add: (change: Change) => Promise<void>;
    /** Every stored change, in no particular order; an entry that cannot be read is skipped. */
    readonly all: () => Promise<readonly Change[]>;
    /** Remove a deleted post's title wherever it occurs, keeping the actions. */
    readonly removePostTitle: (postId: string, configName?: string) => Promise<void>;
}
