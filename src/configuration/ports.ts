import type { Change } from "../changes/index.js";
import type { AlertLatch, NotifyModerators } from "../notifications/index.js";
import type { ThreadConfig } from "./domain/threadConfig.js";

// What the configuration use cases need from outside the module. Adapters (adapters/) implement these, and the
// composition root (src/composition.ts) wires them.

/** One revision of the config page. */
export interface ConfigPageRevision {
    readonly content: string;
    readonly revisionId: string;
    /** The moderator who saved this revision, when Reddit says. */
    readonly authorName?: string | undefined;
}

/** The config page: the subreddit wiki page that holds the thread configs. */
export interface ConfigPage {
    /** The page's current revision, or undefined when it cannot be fetched (the adapter logs why). */
    readonly read: () => Promise<ConfigPageRevision | undefined>;
    /**
     * Writes `content` to the page unless it already has content, and makes it editable by moderators only. Rejects,
     * writing nothing, when it cannot tell whether the page has content.
     */
    readonly install: (content: string) => Promise<void>;
}

/** The stored thread configs exist but cannot be read; re-saving the config page stores a fresh copy. */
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
    readonly writeConfigs: (configs: readonly ThreadConfig[]) => Promise<void>;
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
    /**
     * Stores `configs` and adds `entry` to the change history in one transaction; "conflict", writing nothing, when the
     * list changed since it was read.
     */
    readonly commit: (configs: readonly ThreadConfig[], entry: Change) => Promise<"committed" | "conflict">;
    /** Ends the change without writing. */
    readonly abandon: () => Promise<void>;
}

/** Where the thread configs are stored, as the change path reads and replaces them. */
export interface ThreadConfigStore {
    readonly begin: () => Promise<ListTransaction>;
    readonly read: () => Promise<ListRead>;
}

/** Every port the configuration use cases take; each use case declares the subset it uses. */
export interface ConfigurationPorts {
    readonly notifyModerators: NotifyModerators;
    readonly page: ConfigPage;
    readonly store: ConfigStore;
    readonly threadConfigStore: ThreadConfigStore;
    /** Keeps the alert about an unreadable stored copy to one until fresh thread configs are stored. */
    readonly unreadableAlert: AlertLatch;
}

export type ConfigReadPorts = Pick<ConfigurationPorts, "notifyModerators" | "store" | "unreadableAlert">;
