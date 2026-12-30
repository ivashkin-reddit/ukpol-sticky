import type { ChangeHistoryStore } from "../changes/index.js";
import type { ChangeOutcome, ChangeRequest, Pin, ThreadConfig } from "../configuration/index.js";
import type { Highlights, HighlightLock } from "../highlights/index.js";
import type { AlertLatch, NotifyModerators } from "../notifications/index.js";
import type { PublicationWindow } from "./domain/publicationRules.js";
import type { PendingWrite, RedditIdentity } from "./domain/recoveryRules.js";
import type { NextRefreshReason } from "./domain/refreshRules.js";

// What the rotation use cases need from outside the module. Adapters (adapters/) implement these, and the
// composition root (src/composition/index.ts) wires them.

export interface ManagedComment extends RedditIdentity {
    readonly parentId: string;
    readonly postId: string;
    readonly body: string;
    readonly distinguish: (makeSticky?: boolean) => Promise<void>;
}

/** The parts of a Reddit post that rotation reads and calls. */
export interface ManagedPost extends RedditIdentity {
    readonly title: string;
    /** Its path on Reddit, such as /r/ukpolitics/comments/abc123/daily_thread/. */
    readonly permalink: string;
    readonly createdAt: Date;
    readonly numberOfComments: number;
    readonly body?: string | undefined;
    readonly locked: boolean;
    /** Who distinguished the post ("moderator", say); undefined while it is not distinguished. */
    readonly distinguishedBy: string | undefined;
    readonly addComment: (options: Readonly<{ text: string }>) => Promise<ManagedComment>;
    readonly distinguish: () => Promise<void>;
    readonly edit: (options: Readonly<{ text: string }>) => Promise<void>;
    readonly lock: () => Promise<void>;
}

export interface PostReader<Fields extends keyof ManagedPost> {
    readonly get: (postId: string) => Promise<Pick<ManagedPost, Fields>>;
}

/** The subreddit's posts, as rotation reads and publishes them. */
export interface Posts {
    readonly get: (postId: string) => Promise<ManagedPost>;
    readonly getComment: (commentId: string) => Promise<ManagedComment>;
    /** Submits a new post to the subreddit. */
    readonly publish: (post: Readonly<{ title: string; body: string }>) => Promise<ManagedPost>;
}

/**
 * The rest of a rotation once its new live post is published: distinguishing and pinning the new post, then retiring
 * the old one. Recorded before any of it starts and deleted once all of it is done, so the next refresh after
 * a failure finishes it.
 */
export interface Handover {
    readonly noteDeleted?: boolean;
    readonly newPostId: string;
    /** The live post being retired; undefined when the thread config had none. */
    readonly oldPostId?: string | undefined;
    /** The end note added to the old post, once added: finishing again distinguishes it rather than adding another. */
    readonly endNoteId?: string | undefined;
    /** Target slot, absent for unpinned posts and handovers from before the app stored positions. */
    readonly slot?: number | undefined;
}

/**
 * An ending not yet finished: the live post it ends, and its final note as it was when the ending began, recorded
 * before any of it starts, so a refresh after a failure finishes it even if the thread config changed meanwhile.
 */
export interface Ending {
    readonly postId: string;
    /** The final note to add; empty for none. */
    readonly finalNote: string;
    /** The final note's comment, once added: finishing again distinguishes it rather than adding another. */
    readonly finalNoteId?: string | undefined;
}

/** A live post's own text: who set it, when, and for which thread config. Refreshes keep it until the post rotates. */
export interface OwnTextRecord {
    readonly configName: string;
    readonly moderator: string;
    readonly at: Date;
}

/**
 * Which post is live for each thread config, each live post's comment cap and own text, and handovers and endings not
 * yet finished.
 */
export interface LivePosts {
    /** Thread config name -> ID of its live post. */
    readonly all: () => Promise<Readonly<Record<string, string>>>;
    readonly get: (configName: string) => Promise<string | undefined>;
    /** The names of the thread configs that have a live post, an unfinished handover or an unfinished ending. */
    readonly configNames: () => Promise<readonly string[]>;
    readonly set: (configName: string, postId: string) => Promise<void>;
    /** Detach only the live mapping under its thread lock, preserving recovery state. */
    readonly clearMapping: (name: string) => Promise<void>;
    /**
     * Stops recording the named thread configs' live posts, unfinished handovers and unfinished endings, and forgets the
     * comment caps and own text of the given posts.
     */
    readonly forget: (configNames: readonly string[], postIds: readonly string[]) => Promise<void>;
    /** Thread config name -> its unfinished handover. */
    readonly handovers: () => Promise<Readonly<Record<string, Handover>>>;
    readonly saveHandover: (configName: string, handover: Handover) => Promise<void>;
    readonly forgetHandover: (configName: string) => Promise<void>;
    /** Thread config name -> its unfinished ending. */
    readonly endings: () => Promise<Readonly<Record<string, Ending>>>;
    readonly saveEnding: (configName: string, ending: Ending) => Promise<void>;
    readonly forgetEnding: (configName: string) => Promise<void>;
    /** The post's comment cap, or undefined when none is stored for it. */
    readonly getCommentCap: (postId: string) => Promise<number | undefined>;
    readonly storeCommentCap: (postId: string, commentCap: number) => Promise<void>;
    /** Forgets a post's comment cap, as when it is retired. */
    readonly forgetCommentCap: (postId: string) => Promise<void>;
    /** The post's own text, or undefined when it shows its thread config's body. */
    readonly getOwnText: (postId: string) => Promise<OwnTextRecord | undefined>;
    /** All readable one-post edits by post ID, including outgoing posts during a handover. */
    readonly ownTextRecords: () => Promise<Readonly<Record<string, OwnTextRecord>>>;
    readonly setOwnText: (postId: string, record: OwnTextRecord) => Promise<void>;
    /** Forgets a post's own text, as when it is retired. */
    readonly forgetOwnText: (postId: string) => Promise<void>;
}

/**
 * One refresh at a time per thread config. Triggers and jobs run concurrently: without the lock, two comments that
 * reach a comment cap together would each rotate the thread and publish a replacement.
 */
export interface ThreadLocks {
    /** True for the caller that now holds the thread config's lock; false while another caller holds it. */
    readonly tryLock: (configName: string) => Promise<boolean>;
    readonly unlock: (configName: string) => Promise<void>;
}

/** A pending refresh: which thread config it refreshes, and when it is due. */
export interface PendingRefresh {
    /** Undefined for one scheduled before refreshes were per thread config, which refreshes every thread config. */
    readonly configName: string | undefined;
    readonly runAt: Date;
}

/** Pending refreshes, each of one thread config, and the hourly refresh check. */
export interface RefreshJobs {
    /** Every pending refresh, earliest first, excluding the delivery being handled. */
    readonly pending: () => Promise<readonly PendingRefresh[]>;
    /**
     * Schedules a refresh of the thread config at `runAt`, then cancels its other pending refreshes: the new one is in
     * place before any is cancelled, so a failure in between leaves one pending, never none.
     */
    readonly replaceFor: (configName: string, runAt: Date) => Promise<void>;
    readonly cancelFor: (configName: string) => Promise<void>;
    /** Cancels pending refreshes scheduled before refreshes were per thread config. */
    readonly cancelUnassigned: () => Promise<void>;
    /** Whether the hourly refresh check is scheduled. */
    readonly hasHourlyCheck: () => Promise<boolean>;
    /** Starts the hourly refresh check, replacing any earlier one. */
    readonly startHourlyCheck: () => Promise<void>;
}

/** How a thread config's last refresh ended. */
export type LastRefresh =
    Readonly<{ at: Date; outcome: "failed"; failure: string }> | Readonly<{ at: Date; outcome: "succeeded" }>;

/** A thread config's next refresh as recorded: when it is due, and why. */
export interface ScheduledRefresh {
    readonly at: Date;
    readonly reason: NextRefreshReason;
}

/**
 * Whether a thread config's refreshes are running: how its last ended, when one last succeeded, and when and why its
 * next is due.
 */
export interface RefreshStatus {
    /** Undefined until its first refresh. */
    readonly lastRefresh: LastRefresh | undefined;
    readonly lastSuccessAt: Date | undefined;
    /** Undefined when no refresh of it is scheduled; in the past when one did not run or did not finish. */
    readonly nextRefreshAt: Date | undefined;
    /** Why its next refresh is due; undefined when none is scheduled, or for a record from before reasons were kept. */
    readonly nextRefreshReason: NextRefreshReason | undefined;
}

/** Each thread config's refresh status, recorded as its refreshes run and are scheduled. */
export interface RefreshStatusStore {
    /** The named thread configs' refresh status, by name. */
    readonly read: (configNames: readonly string[]) => Promise<Readonly<Record<string, RefreshStatus>>>;
    readonly recordSuccess: (configName: string, at: Date) => Promise<void>;
    readonly recordFailure: (configName: string, at: Date, failure: string) => Promise<void>;
    /** Records when the thread config's next refresh is due and why, or that none is scheduled. */
    readonly recordNextRefresh: (configName: string, next: ScheduledRefresh | undefined) => Promise<void>;
    readonly forget: (configNames: readonly string[]) => Promise<void>;
}

/** The stored thread configs, running and paused. */
export type LoadThreadConfigs = () => Promise<readonly ThreadConfig[]>;

/**
 * The version of each thread config that its last refresh applied. While a thread config's stored version differs,
 * it needs a refresh at once, so the need to apply a save outlives any pending refresh that rescheduling replaces.
 */
export interface AppliedThreadConfigs {
    /** Whether `config` is the version its last refresh applied; false until a refresh of it has recorded one. */
    readonly matches: (config: ThreadConfig) => Promise<boolean>;
    /**
     * Records `config` as applied, after its refresh, succeeded or failed: so a failed one is retried after the retry
     * delay rather than at once, as if it had changed. While no pin placed is recorded, the version it replaces keeps
     * its pin as the pin placed, so a pin change a failed refresh did not make is made by the next.
     */
    readonly record: (config: ThreadConfig) => Promise<void>;
    /**
     * The pin its live post was last placed for: the one its last successful refresh recorded, or kept when `record`
     * replaced the version it was placed for; until either (for an installation from before this was recorded), its
     * applied version's. A refresh moves the live post only when the
     * thread config's pin differs from it, so moderators' own arrangement is otherwise left as it is. Undefined when
     * neither is recorded or readable.
     */
    readonly readPinPlaced: (configName: string) => Promise<Pin | undefined>;
    /** Records `pin` as the one the thread config's live post was placed for: after a refresh of it succeeded. */
    readonly recordPinPlaced: (configName: string, pin: Pin) => Promise<void>;
    /** The names of the thread configs with an applied version recorded. */
    readonly configNames: () => Promise<readonly string[]>;
    readonly forget: (configNames: readonly string[]) => Promise<void>;
}

/**
 * The refresh check's record of its own runs. Its log lines are its only other trace, and the log stream can drop
 * lines, so a missing line is checked against this.
 */
export interface RefreshCheckRuns {
    readonly complete: (at: Date) => Promise<void>;
    readonly lastCompleted: () => Promise<Date | undefined>;
    /** Records a run at `at`, and forgets the runs before `keepSince`. */
    readonly record: (at: Date, keepSince: Date) => Promise<void>;
    /** The runs recorded, oldest first. */
    readonly list: () => Promise<readonly Date[]>;
}

/**
 * What refreshes recorded for all thread configs at once, before they were per thread config. The upgrade migrates it,
 * then deletes it; nothing writes it any more.
 */
export interface RetiredRefreshRecords {
    /** The thread configs the last refresh of all applied, as JSON; undefined when none is recorded. */
    readonly readAppliedThreadConfigs: () => Promise<string | undefined>;
    /** Deletes the record of applied thread configs and the refresh status kept for all thread configs. */
    readonly delete: () => Promise<void>;
}

/** Every port the rotation use cases take; each use case declares the subset it uses. */
/**
 * Saves a change to the thread configs through configuration's change path: how rotation stores an ending it makes on
 * its own, and the lifecycle actions' saves.
 */
export type ThreadConfigChanges = (request: ChangeRequest) => Promise<ChangeOutcome>;

export type { PendingWrite };
export type { PublicationWindow };
export interface WriteJournal {
    readonly window: (name: string) => Promise<PublicationWindow>;
    readonly saveWindow: (name: string, state: PublicationWindow | undefined) => Promise<void>;
    readonly read: (name: string) => Promise<PendingWrite | undefined>;
    readonly all: () => Promise<Readonly<Record<string, PendingWrite>>>;
    readonly claim: (name: string, value: PendingWrite) => Promise<boolean>;
    readonly store: (name: string, value: PendingWrite) => Promise<void>;
    /** Record a reviewed post only if its claims stay unchanged from the availability check to the write. */
    readonly attachPost: (
        name: string,
        value: PendingWrite & { readonly result: string },
        available: () => Promise<boolean>,
    ) => Promise<boolean>;
    readonly clear: (name: string) => Promise<void>;
}

export interface RotationPorts {
    readonly now: () => number;
    readonly nextAttempt: () => string;
    readonly journal: WriteJournal;
    readonly appliedThreadConfigs: AppliedThreadConfigs;
    /** Where own text changes are recorded. */
    readonly changeHistory: ChangeHistoryStore;
    readonly highlights: Highlights;
    readonly highlightLock: HighlightLock;
    readonly livePosts: LivePosts;
    readonly notifyModerators: NotifyModerators;
    readonly posts: Posts;
    readonly refreshCheckRuns: RefreshCheckRuns;
    /** Keeps the alert about failures that belong to no single thread config to one until a refresh check succeeds. */
    readonly refreshFailureAlert: AlertLatch;
    readonly refreshJobs: RefreshJobs;
    readonly refreshStatus: RefreshStatusStore;
    readonly retiredRefreshRecords: RetiredRefreshRecords;
    readonly threadConfigChanges: ThreadConfigChanges;
    readonly threadConfigs: LoadThreadConfigs;
    /** Keeps the alert about a thread config's failed refreshes to one until it refreshes successfully again. */
    readonly threadFailureAlert: (configName: string) => AlertLatch;
    readonly threadLocks: ThreadLocks;
}
