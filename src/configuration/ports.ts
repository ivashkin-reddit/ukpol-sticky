import type { ChangeHistoryStore, MoveEntry } from "../changes/index.js";
import type { AlertLatch, NotifyModerators } from "../notifications/index.js";
import type { ConfigSaveEntry } from "./domain/changeEntry.js";
import type { ThreadConfig } from "./domain/threadConfig.js";

// What the configuration use cases need from outside the module. Adapters (adapters/) implement these, and the
// composition root (src/composition/index.ts) wires them.

/** One revision of the config page. */
export interface ConfigPageRevision {
    readonly content: string;
    readonly revisionId: string;
    /** The moderator who saved this revision, when Reddit says. */
    readonly authorName?: string | undefined;
}

/**
 * The config page: the subreddit wiki page that held the thread configs until 2.0.0, which moved them into the app and
 * left a notice on it.
 */
export interface ConfigPage {
    /** Whether the subreddit's wiki has the page, read from its page list rather than from a failed read. */
    readonly exists: () => Promise<boolean>;
    /** The page's current revision, or undefined when it cannot be fetched (the adapter logs why). */
    readonly read: () => Promise<ConfigPageRevision | undefined>;
    /** Replaces the page's content with the notice, keeping it editable by moderators only. */
    readonly writeNotice: (content: string, reason: string) => Promise<void>;
}

/** The stored thread configs exist but cannot be read; restoring the latest backup with Import stores a fresh copy. */
export class UnreadableConfigError extends Error {
    public override readonly name = "UnreadableConfigError";
}

/** What the configuration module keeps between events. */
export interface ConfigStore {
    /**
     * The accepted thread configs, or undefined when none have been stored.
     * Rejects with an UnreadableConfigError when the stored copy cannot be read.
     */
    readonly readConfigs: () => Promise<readonly ThreadConfig[] | undefined>;
    /** The config page revision whose thread configs were last accepted. */
    readonly readAcceptedRevision: () => Promise<string | undefined>;
    readonly writeAcceptedRevision: (revisionId: string) => Promise<void>;
    /** The config page revision most recently rejected, so moderators are alerted to it once. */
    readonly readRejectedRevision: () => Promise<string | undefined>;
    readonly writeRejectedRevision: (revisionId: string) => Promise<void>;
}

/** The stored thread configs as a change reads them: none stored yet, the list, or why it cannot be read. */
export type StoredList =
    | Readonly<{ kind: "absent" }>
    | Readonly<{ kind: "readable"; configs: readonly ThreadConfig[] }>
    | Readonly<{ kind: "unreadable"; reason: string }>;

/** The stored list, and the fingerprint of its stored text, which tells whether it changed since a form showed it. */
export interface ListRead {
    readonly list: StoredList;
    readonly listFingerprint: string;
}

/** The stored list read under a watch, for one change: committed whole, or not at all if it changed meanwhile. */
export interface ListTransaction extends ListRead {
    /** Has Web already committed settings independently of the old config page? Check under the list watch. */
    readonly hasWebSave: () => Promise<boolean>;
    /**
     * Stores `configs` and adds `entry` to the change history in one transaction; "conflict", writing nothing, when the
     * list changed since it was read.
     */
    readonly commit: (configs: readonly ThreadConfig[], entry: ConfigSaveEntry) => Promise<"committed" | "conflict">;
    /** Ends the change without writing. */
    readonly abandon: () => Promise<void>;
}

/** Where the thread configs are stored, as the change path reads and replaces them. */
export interface ThreadConfigStore {
    /** Watch post ownership as well for confirmations that refer to a particular live post. */
    readonly begin: (watch?: "livePost") => Promise<ListTransaction>;
    readonly read: () => Promise<ListRead>;
}

/** One revision of a wiki page the app reads. */
export interface PageRevision {
    readonly content: string;
    readonly revisionId: string;
    /** Who saved it, when Reddit says. */
    readonly authorName: string | undefined;
}

/** One revision of the backup page, as Import lists it: its reason says when it was saved, by whom, and why. */
export interface BackupRevision {
    readonly revisionId: string;
    readonly reason: string;
}

/** The backup page: a mod-only wiki page holding every thread config, rewritten after every change. */
export interface BackupPage {
    /** Writes `content` as a new revision with `reason`, making the page mod-only first. */
    readonly write: (content: string, reason: string) => Promise<void>;
    /** The latest revision, or the one named; undefined when the page, or that revision, does not exist. */
    readonly read: (revisionId?: string) => Promise<PageRevision | undefined>;
    /** The latest `limit` revisions, newest first. */
    readonly revisions: (limit: number) => Promise<readonly BackupRevision[]>;
}

/** What the backup page last received, and whether writing it has been failing. */
export interface BackupStateView {
    /** The fingerprint of the thread configs last written. */
    readonly fingerprint: string | undefined;
    readonly savedAt: Date | undefined;
    /** The first failed write since the last one that succeeded. */
    readonly failedAt: Date | undefined;
}

/** The backup page's state, and the lock that keeps two writes of it from landing out of order. */
export interface BackupState {
    readonly read: () => Promise<BackupStateView>;
    /** Stop treating the last confirmed page as current before starting a wiki write. */
    readonly invalidate: () => Promise<void>;
    /** Records a write of the thread configs with `listFingerprint`, which ends any failure. */
    readonly recordWritten: (listFingerprint: string, at: Date) => Promise<void>;
    /** Records a failed write, unless one is already recorded since the last success. */
    readonly recordFailure: (at: Date) => Promise<void>;
    /** Takes the lock; false while another invocation holds it. */
    readonly tryLock: () => Promise<boolean>;
    readonly unlock: () => Promise<void>;
}

/**
 * The backup page's write after a change, run by a job of its own, so the change's request answers without waiting for
 * the wiki.
 */
export interface BackupWrites {
    /** Asks for the stored list to be written to the backup page as soon as the scheduler runs the job. */
    readonly request: () => Promise<void>;
}

/** Which migrations have run in this installation. */
export interface MigrationLog {
    readonly applied: () => Promise<ReadonlySet<string>>;
    readonly record: (id: string, at: Date) => Promise<void>;
}

/** That the config page was retired into the app, and how far its retirement got. */
export interface RetiredMarker {
    readonly at: Date;
    /** The config page revision the thread configs were last taken from; undefined when there was no page. */
    readonly revisionId: string | undefined;
    readonly noticeWritten: boolean;
    readonly problemsAlerted: boolean;
}

/** The config page's retirement, as stored. */
export interface RetirementRecord {
    readonly read: () => Promise<RetiredMarker | undefined>;
    /**
     * Marks the page retired, records `entry` in the change history and forgets the config page's revision records, in
     * one transaction; "already" when another invocation marked it first.
     */
    readonly markRetired: (marker: RetiredMarker, entry: MoveEntry) => Promise<"already" | "marked">;
    readonly update: (marker: RetiredMarker) => Promise<void>;
}

/**
 * What a saved change asks of rotation; rotation implements it, wired in src/composition/index.ts, so configuration never
 * imports rotation.
 */
export interface ThreadRefreshes {
    readonly pendingWrites: () => Promise<readonly string[]>;
    /** A handover can already have a successor before the live mapping switches. */
    readonly matchesLivePost: (configName: string, postId: string | null) => Promise<boolean>;
    /**
     * A refresh of a running thread the change added, changed or resumed; `reason` says who or what asked, as "u/x
     * changed it", for the request's log line.
     */
    readonly request: (configName: string, reason: string) => Promise<void>;
    /** Stop ordinary refreshes on pause. Preserve recovery of work already sent to Reddit. */
    readonly stop: (configName: string) => Promise<void>;
    /** Everything recorded for deleted threads forgotten, each under its lock. */
    readonly forget: (configNames: readonly string[]) => Promise<void>;
    /** The own text of the thread's live post forgotten, so its next refresh gives it the thread's body. */
    readonly dropOwnText: (configName: string) => Promise<void>;
}

/** Every port the configuration use cases take; each use case declares the subset it uses. */
export interface ConfigurationPorts {
    readonly now: () => Date;
    /** Keeps the alert that the backup page is behind to one until a write succeeds. */
    readonly backupFailureAlert: AlertLatch;
    readonly backupPage: BackupPage;
    readonly backupState: BackupState;
    readonly backupWrites: BackupWrites;
    readonly changeHistory: ChangeHistoryStore;
    /** Keeps the alert that an upgrade is unfinished to one until the migrations finish. */
    readonly migrationFailureAlert: AlertLatch;
    readonly migrationLog: MigrationLog;
    readonly notifyModerators: NotifyModerators;
    /** Keeps the alert that the backup page could not be restored to one. */
    readonly restoreFailureAlert: AlertLatch;
    readonly retirement: RetirementRecord;
    readonly page: ConfigPage;
    readonly store: ConfigStore;
    readonly threadConfigStore: ThreadConfigStore;
    readonly threadRefreshes: ThreadRefreshes;
    /** Keeps the alert that more than ten threads run to one until ten or fewer do. */
    readonly tooManyRunningAlert: AlertLatch;
    /** Keeps the alert about an unreadable stored copy to one until fresh thread configs are stored. */
    readonly unreadableAlert: AlertLatch;
}

export type ConfigReadPorts = Pick<ConfigurationPorts, "notifyModerators" | "store" | "unreadableAlert">;
