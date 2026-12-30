import { vi } from "vitest";
import type { Mock } from "vitest";
import type { Change } from "../../src/changes/index.js";
import type { ConfigurationPorts, ThreadConfig, ThreadRefreshes } from "../../src/configuration/index.js";
import type { ConfigStore, RetiredMarker } from "../../src/configuration/ports.js";
import type { NotifyModerators } from "../../src/notifications/index.js";
import { createFakeAlertLatch } from "./fakeAlertLatch.js";
import type { FakeAlertLatch } from "./fakeAlertLatch.js";
import { createFakeBackupPage, createFakeBackupState, createFakeBackupWrites } from "./fakeBackup.js";
import type { FakeBackupPage, FakeBackupState, FakeBackupWrites, StoredBackupRevision } from "./fakeBackup.js";
import { createFakeChangeHistory } from "./fakeChangeHistory.js";
import type { FakeChangeHistory } from "./fakeChangeHistory.js";
import { createFakeConfigPage, createFakeMigrationLog, createFakeRetirementRecord } from "./fakeRetirement.js";
import type { FakeConfigPage, FakeMigrationLog, FakeRetirementRecord } from "./fakeRetirement.js";
import { createFakeThreadConfigStore } from "./fakeThreadConfigStore.js";
import type { FakeThreadConfigStore } from "./fakeThreadConfigStore.js";
import type { CalledMock, Writes } from "./writes.js";

export const VALID_CONFIG_PAGE = [
    "name: daily-thread",
    "enabled: true",
    "title: Daily thread",
    "frequency: daily",
    'postTime: "12:30"',
    "sticky: true",
    "maxComments: 200",
    "body: |",
    "  Hello world",
].join("\n");

// VALID_CONFIG_PAGE's comment cap.
const VALID_PAGE_COMMENT_CAP = 200;

/** The thread config VALID_CONFIG_PAGE defines. */
export const VALID_PAGE_CONFIG: ThreadConfig = {
    name: "daily-thread",
    enabled: true,
    title: "Daily thread",
    frequency: "daily",
    postTime: "12:30",
    sticky: true,
    maxComments: VALID_PAGE_COMMENT_CAP,
    body: "Hello world\n",
};

export interface FakeConfigStore {
    readonly readConfigs: Mock<ConfigStore["readConfigs"]>;
    readonly readAcceptedRevision: Mock<ConfigStore["readAcceptedRevision"]>;
    readonly writeAcceptedRevision: Mock<ConfigStore["writeAcceptedRevision"]>;
    readonly readRejectedRevision: Mock<ConfigStore["readRejectedRevision"]>;
    readonly writeRejectedRevision: Mock<ConfigStore["writeRejectedRevision"]>;
}

export type FakeThreadRefreshes = Readonly<{ refreshes: ThreadRefreshes }> & {
    readonly [K in Exclude<keyof ThreadRefreshes, "pendingWrites">]: Mock<ThreadRefreshes[K]>;
};

export interface FakeConfigurationPorts {
    readonly ports: ConfigurationPorts;
    readonly backupFailureAlert: FakeAlertLatch;
    readonly backupPage: FakeBackupPage;
    readonly backupState: FakeBackupState;
    readonly backupWrites: FakeBackupWrites;
    readonly changeHistory: FakeChangeHistory;
    readonly migrationFailureAlert: FakeAlertLatch;
    readonly migrationLog: FakeMigrationLog;
    readonly notifyModerators: Mock<NotifyModerators>;
    readonly page: FakeConfigPage;
    readonly restoreFailureAlert: FakeAlertLatch;
    readonly retirement: FakeRetirementRecord;
    readonly store: FakeConfigStore;
    readonly threadConfigStore: FakeThreadConfigStore;
    readonly threadRefreshes: FakeThreadRefreshes;
    readonly tooManyRunningAlert: FakeAlertLatch;
    readonly unreadableAlert: FakeAlertLatch;
    /** The thread configs stored now; undefined while none are, or they cannot be read. */
    readonly storedConfigs: () => readonly ThreadConfig[] | undefined;
    /** Stores `configs` as the thread configs, as another invocation's change would. */
    readonly setStoredConfigs: (configs: readonly ThreadConfig[]) => void;
    /** The fingerprint a read of the stored thread configs gives now. */
    readonly listFingerprint: () => string;
    /** Every method that writes, sends or claims, for checking that a use case only reads. */
    readonly writes: Writes;
}

export type FakeConfigurationOptions = Readonly<{
    acceptedRevision?: string;
    /** The migrations already recorded as applied. */
    appliedMigrations?: readonly string[];
    /** The fingerprint the backup state records as last written. */
    backupFingerprint?: string;
    /** The backup page's revisions, oldest first. */
    backupRevisions?: readonly StoredBackupRevision[];
    /** The change history's entries. */
    changes?: readonly Change[];
    /** The subreddit's wiki has no config page. */
    configPageAbsent?: boolean;
    /** How many commits answer "conflict" first, as when other changes land in between. */
    conflicts?: number;
    /** Who saved the config page's revision. */
    pageAuthor?: string;
    pageContent?: string;
    pageRevisionId?: string;
    /** The config page's retirement as already stored. */
    retiredMarker?: RetiredMarker;
    storedConfigs?: readonly ThreadConfig[];
    /** Why the stored thread configs cannot be read, when they cannot. */
    unreadableList?: string;
}>;

/**
 * A config store whose revision records read back what was last written, as Redis would; `forgetRevisions` deletes
 * them, as the retirement's transaction does.
 */
function createFakeStore(
    options: FakeConfigurationOptions,
): Readonly<{ store: FakeConfigStore; forgetRevisions: () => void }> {
    const revisions: { accepted: string | undefined; rejected: string | undefined } = {
        accepted: options.acceptedRevision,
        rejected: undefined,
    };
    const reading =
        (which: "accepted" | "rejected"): (() => Promise<string | undefined>) =>
        async (): Promise<string | undefined> =>
            await Promise.resolve(revisions[which]);
    const writing =
        (which: "accepted" | "rejected"): ((revisionId: string) => Promise<void>) =>
        async (revisionId: string): Promise<void> => {
            revisions[which] = revisionId;
            await Promise.resolve();
        };
    return {
        store: {
            readConfigs: vi.fn<ConfigStore["readConfigs"]>().mockResolvedValue(options.storedConfigs),
            readAcceptedRevision: vi.fn<ConfigStore["readAcceptedRevision"]>().mockImplementation(reading("accepted")),
            writeAcceptedRevision: vi
                .fn<ConfigStore["writeAcceptedRevision"]>()
                .mockImplementation(writing("accepted")),
            readRejectedRevision: vi.fn<ConfigStore["readRejectedRevision"]>().mockImplementation(reading("rejected")),
            writeRejectedRevision: vi
                .fn<ConfigStore["writeRejectedRevision"]>()
                .mockImplementation(writing("rejected")),
        },
        forgetRevisions: (): void => {
            revisions.accepted = undefined;
            revisions.rejected = undefined;
        },
    };
}

/** Thread refreshes whose every method is a mock that resolves. */
function createFakeThreadRefreshes(): FakeThreadRefreshes {
    const actions = {
        matchesLivePost: vi.fn<ThreadRefreshes["matchesLivePost"]>().mockResolvedValue(true),
        request: vi.fn<ThreadRefreshes["request"]>().mockResolvedValue(undefined),
        stop: vi.fn<ThreadRefreshes["stop"]>().mockResolvedValue(undefined),
        forget: vi.fn<ThreadRefreshes["forget"]>().mockResolvedValue(undefined),
        dropOwnText: vi.fn<ThreadRefreshes["dropOwnText"]>().mockResolvedValue(undefined),
    };
    return {
        refreshes: { ...actions, pendingWrites: async (): Promise<readonly string[]> => await Promise.resolve([]) },
        ...actions,
    };
}

/** The writing methods of a set of configuration fakes, as far as their calls go. */
type ConfigurationWriteMethods = Readonly<{
    backupFailureAlert: Readonly<Record<"claim", CalledMock>>;
    backupPage: Readonly<Record<"write", CalledMock>>;
    backupState: Readonly<Record<"invalidate" | "recordFailure" | "recordWritten", CalledMock>>;
    backupWrites: Readonly<Record<"request", CalledMock>>;
    changeHistory: Readonly<Record<"add", CalledMock>>;
    migrationFailureAlert: Readonly<Record<"claim", CalledMock>>;
    migrationLog: Readonly<Record<"record", CalledMock>>;
    notifyModerators: CalledMock;
    page: Readonly<Record<"writeNotice", CalledMock>>;
    restoreFailureAlert: Readonly<Record<"claim", CalledMock>>;
    retirement: Readonly<Record<"markRetired" | "update", CalledMock>>;
    store: Readonly<Record<"writeAcceptedRevision" | "writeRejectedRevision", CalledMock>>;
    threadConfigStore: Readonly<Record<"commit", CalledMock>>;
    threadRefreshes: Readonly<Record<"dropOwnText" | "forget" | "request" | "stop", CalledMock>>;
    tooManyRunningAlert: Readonly<Record<"claim" | "release", CalledMock>>;
    unreadableAlert: Readonly<Record<"claim" | "confirm" | "release", CalledMock>>;
}>;

/** The writing methods of a set of configuration fakes, by name. */
function listWrites(fakes: ConfigurationWriteMethods): Writes {
    return {
        "backupFailureAlert.claim": fakes.backupFailureAlert.claim,
        "backupPage.write": fakes.backupPage.write,
        "backupState.invalidate": fakes.backupState.invalidate,
        "backupState.recordFailure": fakes.backupState.recordFailure,
        "backupState.recordWritten": fakes.backupState.recordWritten,
        "backupWrites.request": fakes.backupWrites.request,
        "changeHistory.add": fakes.changeHistory.add,
        "migrationFailureAlert.claim": fakes.migrationFailureAlert.claim,
        "migrationLog.record": fakes.migrationLog.record,
        "notifyModerators": fakes.notifyModerators,
        "page.writeNotice": fakes.page.writeNotice,
        "restoreFailureAlert.claim": fakes.restoreFailureAlert.claim,
        "retirement.markRetired": fakes.retirement.markRetired,
        "retirement.update": fakes.retirement.update,
        "store.writeAcceptedRevision": fakes.store.writeAcceptedRevision,
        "store.writeRejectedRevision": fakes.store.writeRejectedRevision,
        "threadConfigStore.commit": fakes.threadConfigStore.commit,
        "threadRefreshes.dropOwnText": fakes.threadRefreshes.dropOwnText,
        "threadRefreshes.forget": fakes.threadRefreshes.forget,
        "threadRefreshes.request": fakes.threadRefreshes.request,
        "threadRefreshes.stop": fakes.threadRefreshes.stop,
        "tooManyRunningAlert.claim": fakes.tooManyRunningAlert.claim,
        "tooManyRunningAlert.release": fakes.tooManyRunningAlert.release,
        "unreadableAlert.claim": fakes.unreadableAlert.claim,
        "unreadableAlert.confirm": fakes.unreadableAlert.confirm,
        "unreadableAlert.release": fakes.unreadableAlert.release,
    };
}

/** The config page's first revision, as the options describe it. */
function configPageOf(options: FakeConfigurationOptions): ReturnType<typeof createFakeConfigPage> {
    return createFakeConfigPage(
        options.configPageAbsent === true
            ? undefined
            : {
                  content: options.pageContent ?? VALID_CONFIG_PAGE,
                  revisionId: options.pageRevisionId ?? "rev-2",
                  authorName: options.pageAuthor,
              },
    );
}

/** Every configuration fake, as the options seed it. */
function createFakes(
    options: FakeConfigurationOptions,
): Omit<FakeConfigurationPorts, "listFingerprint" | "ports" | "setStoredConfigs" | "storedConfigs" | "writes"> {
    const changeHistory = createFakeChangeHistory(options.changes);
    const { store, forgetRevisions } = createFakeStore(options);
    return {
        backupFailureAlert: createFakeAlertLatch(),
        backupPage: createFakeBackupPage(options.backupRevisions),
        backupState: createFakeBackupState(options.backupFingerprint),
        backupWrites: createFakeBackupWrites(),
        changeHistory,
        migrationFailureAlert: createFakeAlertLatch(),
        migrationLog: createFakeMigrationLog(options.appliedMigrations ?? []),
        notifyModerators: vi.fn<NotifyModerators>().mockResolvedValue(undefined),
        page: configPageOf(options),
        restoreFailureAlert: createFakeAlertLatch(),
        retirement: createFakeRetirementRecord(options.retiredMarker, {
            changeHistory: changeHistory.store,
            forgetRevisions,
        }),
        store,
        threadConfigStore: createFakeThreadConfigStore({
            ...(options.storedConfigs === undefined ? {} : { configs: options.storedConfigs }),
            ...(options.unreadableList === undefined ? {} : { unreadable: options.unreadableList }),
            conflicts: options.conflicts ?? 0,
            changeHistory: changeHistory.store,
        }),
        threadRefreshes: createFakeThreadRefreshes(),
        tooManyRunningAlert: createFakeAlertLatch(),
        unreadableAlert: createFakeAlertLatch(),
    };
}

/**
 * Configuration ports whose every method is a typed mock, each fake reading back what was written, as Redis and the
 * wiki would. The config page reads as revision "rev-2" of `pageContent`; nothing is stored unless `storedConfigs` is
 * given; the change history holds `changes`; the backup page holds `backupRevisions`.
 */
export function createFakeConfigurationPorts(options: FakeConfigurationOptions = {}): FakeConfigurationPorts {
    const fakes = createFakes(options);
    return {
        ports: {
            now: (): Date => new Date(),
            backupFailureAlert: fakes.backupFailureAlert.latch,
            backupPage: fakes.backupPage.page,
            backupState: fakes.backupState.state,
            backupWrites: fakes.backupWrites.writes,
            changeHistory: fakes.changeHistory.store,
            migrationFailureAlert: fakes.migrationFailureAlert.latch,
            migrationLog: fakes.migrationLog.log,
            notifyModerators: fakes.notifyModerators,
            page: fakes.page.page,
            restoreFailureAlert: fakes.restoreFailureAlert.latch,
            retirement: fakes.retirement.record,
            store: fakes.store,
            threadConfigStore: fakes.threadConfigStore.store,
            threadRefreshes: fakes.threadRefreshes.refreshes,
            tooManyRunningAlert: fakes.tooManyRunningAlert.latch,
            unreadableAlert: fakes.unreadableAlert.latch,
        },
        ...fakes,
        storedConfigs: fakes.threadConfigStore.stored,
        setStoredConfigs: fakes.threadConfigStore.setStored,
        listFingerprint: fakes.threadConfigStore.listFingerprint,
        writes: listWrites(fakes),
    };
}
