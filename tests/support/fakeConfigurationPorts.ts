import { vi } from "vitest";
import type { Mock } from "vitest";
import type { Change } from "../../src/changes/index.js";
import type { ConfigPage, ConfigStore, ConfigurationPorts, ThreadConfig } from "../../src/configuration/index.js";
import type { NotifyModerators } from "../../src/notifications/index.js";
import { createFakeAlertLatch } from "./fakeAlertLatch.js";
import type { FakeAlertLatch } from "./fakeAlertLatch.js";
import { createFakeBackupPage, createFakeBackupState } from "./fakeBackup.js";
import type { FakeBackupPage, FakeBackupState, StoredBackupRevision } from "./fakeBackup.js";
import { createFakeChangeHistory } from "./fakeChangeHistory.js";
import type { FakeChangeHistory } from "./fakeChangeHistory.js";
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

export interface FakeConfigStore {
    readonly readConfigs: Mock<ConfigStore["readConfigs"]>;
    readonly writeConfigs: Mock<ConfigStore["writeConfigs"]>;
    readonly readAcceptedRevision: Mock<ConfigStore["readAcceptedRevision"]>;
    readonly writeAcceptedRevision: Mock<ConfigStore["writeAcceptedRevision"]>;
    readonly readRejectedRevision: Mock<ConfigStore["readRejectedRevision"]>;
    readonly writeRejectedRevision: Mock<ConfigStore["writeRejectedRevision"]>;
}

export interface FakeConfigurationPorts {
    readonly ports: ConfigurationPorts;
    readonly backupFailureAlert: FakeAlertLatch;
    readonly backupPage: FakeBackupPage;
    readonly backupState: FakeBackupState;
    readonly changeHistory: FakeChangeHistory;
    readonly notifyModerators: Mock<NotifyModerators>;
    readonly page: Readonly<{ read: Mock<ConfigPage["read"]>; install: Mock<ConfigPage["install"]> }>;
    readonly store: FakeConfigStore;
    readonly threadConfigStore: FakeThreadConfigStore;
    readonly unreadableAlert: FakeAlertLatch;
    /** Stores `configs` as the thread configs, as another invocation's change would. */
    readonly setStoredConfigs: (configs: readonly ThreadConfig[]) => void;
    /** Every method that writes, sends or claims, for checking that a use case only reads. */
    readonly writes: Writes;
}

export type FakeConfigurationOptions = Readonly<{
    acceptedRevision?: string;
    /** The fingerprint the backup state records as last written. */
    backupFingerprint?: string;
    /** The backup page's revisions, oldest first. */
    backupRevisions?: readonly StoredBackupRevision[];
    /** The change history's entries. */
    changes?: readonly Change[];
    pageContent?: string;
    storedConfigs?: readonly ThreadConfig[];
    /** Why the stored thread configs cannot be read, when they cannot. */
    unreadableList?: string;
}>;

/** A config store whose revision records read back what was last written, as Redis would. */
function createFakeStore(options: FakeConfigurationOptions): FakeConfigStore {
    const revisions: { accepted: string | undefined; rejected: string | undefined } = {
        accepted: options.acceptedRevision,
        rejected: undefined,
    };
    return {
        readConfigs: vi.fn<ConfigStore["readConfigs"]>().mockResolvedValue(options.storedConfigs),
        writeConfigs: vi.fn<ConfigStore["writeConfigs"]>().mockResolvedValue(undefined),
        readAcceptedRevision: vi
            .fn<ConfigStore["readAcceptedRevision"]>()
            .mockImplementation(async (): Promise<string | undefined> => await Promise.resolve(revisions.accepted)),
        writeAcceptedRevision: vi
            .fn<ConfigStore["writeAcceptedRevision"]>()
            .mockImplementation(async (revisionId: string): Promise<void> => {
                revisions.accepted = revisionId;
                await Promise.resolve();
            }),
        readRejectedRevision: vi
            .fn<ConfigStore["readRejectedRevision"]>()
            .mockImplementation(async (): Promise<string | undefined> => await Promise.resolve(revisions.rejected)),
        writeRejectedRevision: vi
            .fn<ConfigStore["writeRejectedRevision"]>()
            .mockImplementation(async (revisionId: string): Promise<void> => {
                revisions.rejected = revisionId;
                await Promise.resolve();
            }),
    };
}

/** The writing methods of a set of configuration fakes, as far as their calls go. */
type ConfigurationWriteMethods = Readonly<{
    backupFailureAlert: Readonly<Record<"claim", CalledMock>>;
    backupPage: Readonly<Record<"write", CalledMock>>;
    backupState: Readonly<Record<"recordFailure" | "recordWritten", CalledMock>>;
    changeHistory: Readonly<Record<"add", CalledMock>>;
    notifyModerators: CalledMock;
    page: Readonly<Record<"install", CalledMock>>;
    store: Readonly<Record<"writeAcceptedRevision" | "writeConfigs" | "writeRejectedRevision", CalledMock>>;
    threadConfigStore: Readonly<Record<"commit", CalledMock>>;
    unreadableAlert: Readonly<Record<"claim" | "confirm" | "release", CalledMock>>;
}>;

/** The writing methods of a set of configuration fakes, by name. */
function listWrites(fakes: ConfigurationWriteMethods): Writes {
    return {
        "store.writeConfigs": fakes.store.writeConfigs,
        "store.writeAcceptedRevision": fakes.store.writeAcceptedRevision,
        "store.writeRejectedRevision": fakes.store.writeRejectedRevision,
        "threadConfigStore.commit": fakes.threadConfigStore.commit,
        "backupPage.write": fakes.backupPage.write,
        "backupState.recordWritten": fakes.backupState.recordWritten,
        "backupState.recordFailure": fakes.backupState.recordFailure,
        "backupFailureAlert.claim": fakes.backupFailureAlert.claim,
        "changeHistory.add": fakes.changeHistory.add,
        "page.install": fakes.page.install,
        "notifyModerators": fakes.notifyModerators,
        "unreadableAlert.claim": fakes.unreadableAlert.claim,
        "unreadableAlert.confirm": fakes.unreadableAlert.confirm,
        "unreadableAlert.release": fakes.unreadableAlert.release,
    };
}

/**
 * Configuration ports whose every method is a typed mock, each fake reading back what was written, as Redis and the
 * wiki would. The config page reads as revision "rev-2" of `pageContent`; nothing is stored unless `storedConfigs` is
 * given; the change history holds `changes`; the backup page holds `backupRevisions`.
 */
export function createFakeConfigurationPorts(options: FakeConfigurationOptions = {}): FakeConfigurationPorts {
    const fakes = {
        backupFailureAlert: createFakeAlertLatch(),
        backupPage: createFakeBackupPage(options.backupRevisions),
        backupState: createFakeBackupState(options.backupFingerprint),
        changeHistory: createFakeChangeHistory(options.changes),
        notifyModerators: vi.fn<NotifyModerators>().mockResolvedValue(undefined),
        page: {
            read: vi.fn<ConfigPage["read"]>().mockResolvedValue({
                content: options.pageContent ?? VALID_CONFIG_PAGE,
                revisionId: "rev-2",
            }),
            install: vi.fn<ConfigPage["install"]>().mockResolvedValue(undefined),
        },
        store: createFakeStore(options),
        threadConfigStore: createFakeThreadConfigStore({
            ...(options.storedConfigs === undefined ? {} : { configs: options.storedConfigs }),
            ...(options.unreadableList === undefined ? {} : { unreadable: options.unreadableList }),
        }),
        unreadableAlert: createFakeAlertLatch(),
    };

    return {
        ports: {
            backupFailureAlert: fakes.backupFailureAlert.latch,
            backupPage: fakes.backupPage.page,
            backupState: fakes.backupState.state,
            changeHistory: fakes.changeHistory.store,
            notifyModerators: fakes.notifyModerators,
            page: fakes.page,
            store: fakes.store,
            threadConfigStore: fakes.threadConfigStore.store,
            unreadableAlert: fakes.unreadableAlert.latch,
        },
        ...fakes,
        setStoredConfigs: fakes.threadConfigStore.setStored,
        writes: listWrites(fakes),
    };
}
