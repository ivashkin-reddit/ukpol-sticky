import { vi } from "vitest";
import type { Mock } from "vitest";
import type { ThreadConfig } from "../../src/configuration/index.js";
import type { Highlight, HighlightSession } from "../../src/highlights/index.js";
import type { AlertLatch, NotifyModerators } from "../../src/notifications/index.js";
import type { RotationPorts } from "../../src/rotation/index.js";
import type {
    LivePosts,
    LoadThreadConfigs,
    PendingRefresh,
    Posts,
    RefreshJobs,
    RefreshStatusStore,
    RetiredRefreshRecords,
    PublicationWindow,
    PendingWrite,
    ThreadConfigChanges,
} from "../../src/rotation/ports.js";
import { createFakeAlertLatch } from "./fakeAlertLatch.js";
import type { FakeAlertLatch } from "./fakeAlertLatch.js";
import { createFakeChangeHistory } from "./fakeChangeHistory.js";
import type { FakeChangeHistory } from "./fakeChangeHistory.js";
import { createFakeHighlights } from "./fakeHighlights.js";
import type { FakeHighlights } from "./fakeHighlights.js";
import { createFakeLivePosts } from "./fakeLivePosts.js";
import type { FakeLivePosts } from "./fakeLivePosts.js";
import { createFakeAppliedThreadConfigs, createFakeRefreshCheckRuns } from "./fakeRefreshRecords.js";
import type { FakeAppliedThreadConfigs, FakeRefreshCheckRuns } from "./fakeRefreshRecords.js";
import { createFakeThreadFailureAlerts, createFakeThreadLocks } from "./fakeThreadLocks.js";
import type { FakeThreadLocks } from "./fakeThreadLocks.js";
import type { CalledMock, Writes } from "./writes.js";

export interface FakeRotationPorts {
    readonly ports: RotationPorts & HighlightSession;
    readonly journal: RotationPorts["journal"];
    readonly appliedThreadConfigs: FakeAppliedThreadConfigs;
    readonly changeHistory: FakeChangeHistory;
    readonly highlights: FakeHighlights;
    readonly livePosts: FakeLivePosts;
    readonly notifyModerators: Mock<NotifyModerators>;
    readonly posts: Readonly<{
        get: Mock<Posts["get"]>;
        getComment: Mock<Posts["getComment"]>;
        publish: Mock<Posts["publish"]>;
    }>;
    readonly refreshCheckRuns: FakeRefreshCheckRuns;
    readonly refreshFailureAlert: FakeAlertLatch;
    readonly refreshJobs: Readonly<{
        pending: Mock<RefreshJobs["pending"]>;
        replaceFor: Mock<RefreshJobs["replaceFor"]>;
        cancelFor: Mock<RefreshJobs["cancelFor"]>;
        cancelUnassigned: Mock<RefreshJobs["cancelUnassigned"]>;
        hasHourlyCheck: Mock<RefreshJobs["hasHourlyCheck"]>;
        startHourlyCheck: Mock<RefreshJobs["startHourlyCheck"]>;
    }>;
    readonly refreshStatus: Readonly<{
        read: Mock<RefreshStatusStore["read"]>;
        recordSuccess: Mock<RefreshStatusStore["recordSuccess"]>;
        recordFailure: Mock<RefreshStatusStore["recordFailure"]>;
        recordNextRefresh: Mock<RefreshStatusStore["recordNextRefresh"]>;
        forget: Mock<RefreshStatusStore["forget"]>;
    }>;
    readonly retiredRefreshRecords: Readonly<{
        readAppliedThreadConfigs: Mock<RetiredRefreshRecords["readAppliedThreadConfigs"]>;
        delete: Mock<RetiredRefreshRecords["delete"]>;
    }>;
    /** Answers unchanged unless a test says otherwise. */
    readonly threadConfigChanges: Mock<ThreadConfigChanges>;
    readonly threadConfigs: Mock<LoadThreadConfigs>;
    /** The latch of the alert about the named thread config's failed refreshes, the same one each time. */
    readonly threadFailureAlert: (configName: string) => FakeAlertLatch;
    readonly threadLocks: FakeThreadLocks;
    /** Every method that writes, schedules, posts, sends or locks, for checking that a use case only reads. */
    readonly writes: Writes;
}

/** The writing methods of a set of rotation fakes, as far as their calls go. */
type RotationWriteMethods = Readonly<{
    appliedThreadConfigs: Readonly<Record<"forget" | "record", CalledMock>>;
    changeHistory: Readonly<Record<"add", CalledMock>>;
    highlights: Readonly<Record<"pin" | "reorder" | "unpin" | "highlightLock", CalledMock>>;
    livePosts: Readonly<
        Record<
            | "forget"
            | "forgetCommentCap"
            | "forgetEnding"
            | "forgetHandover"
            | "forgetOwnText"
            | "saveEnding"
            | "saveHandover"
            | "set"
            | "setOwnText"
            | "storeCommentCap",
            CalledMock
        >
    >;
    notifyModerators: CalledMock;
    posts: Readonly<Record<"publish", CalledMock>>;
    refreshCheckRuns: Readonly<Record<"record", CalledMock>>;
    refreshFailureAlert: Readonly<Record<"claim", CalledMock>>;
    refreshJobs: Readonly<Record<"cancelFor" | "cancelUnassigned" | "replaceFor" | "startHourlyCheck", CalledMock>>;
    refreshStatus: Readonly<Record<"forget" | "recordFailure" | "recordNextRefresh" | "recordSuccess", CalledMock>>;
    retiredRefreshRecords: Readonly<Record<"delete", CalledMock>>;
    threadConfigChanges: CalledMock;
    threadLocks: Readonly<Record<"tryLock", CalledMock>>;
}>;

/** The writing methods of `fakes`, by name. */
function listWrites(fakes: RotationWriteMethods): Writes {
    return {
        "appliedThreadConfigs.record": fakes.appliedThreadConfigs.record,
        "appliedThreadConfigs.forget": fakes.appliedThreadConfigs.forget,
        "changeHistory.add": fakes.changeHistory.add,
        "highlights.highlightLock": fakes.highlights.highlightLock,
        "highlights.pin": fakes.highlights.pin,
        "highlights.unpin": fakes.highlights.unpin,
        "highlights.reorder": fakes.highlights.reorder,
        "livePosts.set": fakes.livePosts.set,
        "livePosts.forget": fakes.livePosts.forget,
        "livePosts.saveHandover": fakes.livePosts.saveHandover,
        "livePosts.forgetHandover": fakes.livePosts.forgetHandover,
        "livePosts.saveEnding": fakes.livePosts.saveEnding,
        "livePosts.forgetEnding": fakes.livePosts.forgetEnding,
        "livePosts.storeCommentCap": fakes.livePosts.storeCommentCap,
        "livePosts.forgetCommentCap": fakes.livePosts.forgetCommentCap,
        "livePosts.setOwnText": fakes.livePosts.setOwnText,
        "livePosts.forgetOwnText": fakes.livePosts.forgetOwnText,
        "notifyModerators": fakes.notifyModerators,
        "posts.publish": fakes.posts.publish,
        "refreshCheckRuns.record": fakes.refreshCheckRuns.record,
        "refreshFailureAlert.claim": fakes.refreshFailureAlert.claim,
        "refreshJobs.replaceFor": fakes.refreshJobs.replaceFor,
        "refreshJobs.cancelFor": fakes.refreshJobs.cancelFor,
        "refreshJobs.cancelUnassigned": fakes.refreshJobs.cancelUnassigned,
        "refreshJobs.startHourlyCheck": fakes.refreshJobs.startHourlyCheck,
        "refreshStatus.recordSuccess": fakes.refreshStatus.recordSuccess,
        "refreshStatus.recordFailure": fakes.refreshStatus.recordFailure,
        "refreshStatus.recordNextRefresh": fakes.refreshStatus.recordNextRefresh,
        "refreshStatus.forget": fakes.refreshStatus.forget,
        "retiredRefreshRecords.delete": fakes.retiredRefreshRecords.delete,
        "threadConfigChanges": fakes.threadConfigChanges,
        "threadLocks.tryLock": fakes.threadLocks.tryLock,
    };
}

function createFakeRefreshStatus(): FakeRotationPorts["refreshStatus"] {
    return {
        read: vi.fn<RefreshStatusStore["read"]>().mockResolvedValue({}),
        recordSuccess: vi.fn<RefreshStatusStore["recordSuccess"]>().mockResolvedValue(undefined),
        recordFailure: vi.fn<RefreshStatusStore["recordFailure"]>().mockResolvedValue(undefined),
        recordNextRefresh: vi.fn<RefreshStatusStore["recordNextRefresh"]>().mockResolvedValue(undefined),
        forget: vi.fn<RefreshStatusStore["forget"]>().mockResolvedValue(undefined),
    };
}

/** Posts with no answers of their own: each test sets what it reads and publishes. */
function createFakePosts(): FakeRotationPorts["posts"] {
    return {
        get: vi.fn<Posts["get"]>(),
        getComment: vi.fn<Posts["getComment"]>(),
        publish: vi.fn<Posts["publish"]>(),
    };
}

/** When each fake pending refresh is due: later than any time a test runs at, so never overdue. */
export const PENDING_REFRESH_AT = new Date("2100-01-01T00:00:00Z");

function createFakeRefreshJobs(configs: readonly ThreadConfig[]): FakeRotationPorts["refreshJobs"] {
    const pending = configs
        .filter((config): boolean => config.enabled)
        .map((config): PendingRefresh => ({ configName: config.name, runAt: PENDING_REFRESH_AT }));
    return {
        pending: vi.fn<RefreshJobs["pending"]>().mockResolvedValue(pending),
        replaceFor: vi.fn<RefreshJobs["replaceFor"]>().mockResolvedValue(undefined),
        cancelFor: vi.fn<RefreshJobs["cancelFor"]>().mockResolvedValue(undefined),
        cancelUnassigned: vi.fn<RefreshJobs["cancelUnassigned"]>().mockResolvedValue(undefined),
        hasHourlyCheck: vi.fn<RefreshJobs["hasHourlyCheck"]>().mockResolvedValue(true),
        startHourlyCheck: vi.fn<RefreshJobs["startHourlyCheck"]>().mockResolvedValue(undefined),
    };
}

function fakeJournal(): RotationPorts["journal"] {
    const writes = new Map<string, PendingWrite>();
    const windows = new Map<string, PublicationWindow | undefined>();
    return {
        window: async (name: string): Promise<PublicationWindow> =>
            await Promise.resolve(windows.get(name) ?? { posts: [], held: false }),
        saveWindow: async (name: string, state: PublicationWindow | undefined): Promise<void> => {
            windows.set(name, state);
            await Promise.resolve();
        },
        read: async (name: string): Promise<PendingWrite | undefined> => await Promise.resolve(writes.get(name)),
        claim: async (name: string, value: PendingWrite): Promise<boolean> => {
            if (writes.has(name)) {
                return false;
            }
            writes.set(name, value);
            return await Promise.resolve(true);
        },
        attachPost: async (
            name: string,
            value: PendingWrite & { readonly result: string },
            available: () => Promise<boolean>,
        ): Promise<boolean> => {
            if (!(await available())) {
                return false;
            }
            writes.set(name, value);
            return true;
        },
        store: async (name: string, value: PendingWrite): Promise<void> => {
            writes.set(name, value);
            await Promise.resolve();
        },
        clear: async (name: string): Promise<void> => {
            writes.delete(name);
            await Promise.resolve();
        },
        all: async (): Promise<Readonly<Record<string, PendingWrite>>> =>
            await Promise.resolve(Object.fromEntries(writes)),
    };
}
/**
 * Rotation ports whose every method is a typed mock: no live posts (unless `livePosts` implements them), a refresh of
 * each enabled thread config pending and the hourly check scheduled, alert latches that can be claimed, working thread
 * locks, `configs` as the thread configs in force, each enabled one already applied by its refresh, and `highlights`
 * as the subreddit's highlights, which behave as Reddit's.
 */
export function createFakeRotationPorts(
    configs: readonly ThreadConfig[] = [],
    livePosts: Partial<LivePosts> = {},
    highlights: readonly Highlight[] = [],
): FakeRotationPorts {
    let sequence = 0;
    const fakes: Omit<FakeRotationPorts, "ports" | "writes"> = {
        appliedThreadConfigs: createFakeAppliedThreadConfigs(configs),
        changeHistory: createFakeChangeHistory(),
        highlights: createFakeHighlights(highlights),
        livePosts: createFakeLivePosts(livePosts),
        journal: fakeJournal(),
        notifyModerators: vi.fn<NotifyModerators>().mockResolvedValue(undefined),
        posts: createFakePosts(),
        refreshCheckRuns: createFakeRefreshCheckRuns([]),
        refreshFailureAlert: createFakeAlertLatch(),
        refreshJobs: createFakeRefreshJobs(configs),
        refreshStatus: createFakeRefreshStatus(),
        retiredRefreshRecords: {
            readAppliedThreadConfigs: vi
                .fn<RetiredRefreshRecords["readAppliedThreadConfigs"]>()
                .mockResolvedValue(undefined),
            delete: vi.fn<RetiredRefreshRecords["delete"]>().mockResolvedValue(undefined),
        },
        threadConfigChanges: vi.fn<ThreadConfigChanges>().mockResolvedValue({ kind: "unchanged" }),
        threadConfigs: vi.fn<LoadThreadConfigs>().mockResolvedValue(configs),
        threadFailureAlert: createFakeThreadFailureAlerts(),
        threadLocks: createFakeThreadLocks(),
    };

    return {
        ports: {
            ...fakes,
            now: (): number => Date.now(),
            nextAttempt: (): string => {
                sequence += 1;
                return `attempt-${String(sequence)}`;
            },
            changeHistory: fakes.changeHistory.store,
            highlightLock: fakes.highlights.highlightLock,
            reserveHighlights: vi.fn<HighlightSession["reserveHighlights"]>().mockResolvedValue(undefined),
            highlights: fakes.highlights.highlights,
            refreshFailureAlert: fakes.refreshFailureAlert.latch,
            threadFailureAlert: (configName: string): AlertLatch => fakes.threadFailureAlert(configName).latch,
            threadLocks: fakes.threadLocks,
        },
        ...fakes,
        writes: listWrites(fakes),
    };
}
