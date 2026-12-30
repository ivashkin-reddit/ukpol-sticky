import { vi } from "vitest";
import type { Mock } from "vitest";
import type {
    BackupPage,
    BackupState,
    BackupStateView,
    BackupWrites,
    PageRevision,
} from "../../src/configuration/ports.js";
import type { BackupRevision } from "../../src/configuration/views.js";

// The backup page and its state, as the fake configuration ports keep them: in memory, reading back what was written.

export interface FakeBackupPage {
    readonly page: BackupPage;
    readonly write: Mock<BackupPage["write"]>;
    readonly read: Mock<BackupPage["read"]>;
    readonly revisions: Mock<BackupPage["revisions"]>;
}

export interface FakeBackupState {
    readonly state: BackupState;
    readonly read: Mock<BackupState["read"]>;
    readonly invalidate: Mock<BackupState["invalidate"]>;
    readonly recordWritten: Mock<BackupState["recordWritten"]>;
    readonly recordFailure: Mock<BackupState["recordFailure"]>;
    readonly tryLock: Mock<BackupState["tryLock"]>;
    readonly unlock: Mock<BackupState["unlock"]>;
}

export interface FakeBackupWrites {
    readonly writes: BackupWrites;
    readonly request: Mock<BackupWrites["request"]>;
}

/** One revision as the fake page keeps it. */
export interface StoredBackupRevision {
    readonly revisionId: string;
    readonly content: string;
    readonly reason: string;
    /** Who wrote it; the app account when not given. */
    readonly author?: string;
}

// The account the app writes as.
const APP_ACCOUNT = "ukpol-sticky";
// A revision ID's last group is 12 digits.
const REVISION_DIGITS = 12;

/** A revision ID of the shape Reddit gives, numbered. */
export function backupRevisionId(index: number): string {
    return `00000000-0000-4000-8000-${String(index).padStart(REVISION_DIGITS, "0")}`;
}

/** A backup page whose revisions start as `revisions`, oldest first; each write adds one. */
export function createFakeBackupPage(revisions: readonly StoredBackupRevision[] = []): FakeBackupPage {
    const kept = [...revisions];
    const write = vi
        .fn<BackupPage["write"]>()
        .mockImplementation(async (content: string, reason: string): Promise<void> => {
            kept.push({ revisionId: backupRevisionId(kept.length + 1), content, reason });
            await Promise.resolve();
        });
    const read = vi
        .fn<BackupPage["read"]>()
        .mockImplementation(async (revisionId?: string): Promise<PageRevision | undefined> => {
            const found =
                revisionId === undefined
                    ? kept.at(-1)
                    : kept.find((revision: StoredBackupRevision): boolean => revision.revisionId === revisionId);
            return await Promise.resolve(
                found === undefined
                    ? undefined
                    : { content: found.content, revisionId: found.revisionId, authorName: found.author ?? APP_ACCOUNT },
            );
        });
    const listRevisions = vi.fn<BackupPage["revisions"]>().mockImplementation(
        async (limit: number): Promise<readonly BackupRevision[]> =>
            await Promise.resolve(
                kept
                    .toReversed()
                    .slice(0, limit)
                    .map((revision: StoredBackupRevision): BackupRevision => ({
                        revisionId: revision.revisionId,
                        reason: revision.reason,
                    })),
            ),
    );
    return { page: { write, read, revisions: listRevisions }, write, read, revisions: listRevisions };
}

/** The backup state, starting with `fingerprint` recorded as written; its lock is free until taken. */
export function createFakeBackupState(fingerprint: string | undefined): FakeBackupState {
    const view: { fingerprint: string | undefined; savedAt: Date | undefined; failedAt: Date | undefined } = {
        fingerprint,
        savedAt: undefined,
        failedAt: undefined,
    };
    const lock = { held: false };
    const read = vi
        .fn<BackupState["read"]>()
        .mockImplementation(async (): Promise<BackupStateView> => await Promise.resolve({ ...view }));
    const invalidate = vi.fn<BackupState["invalidate"]>().mockImplementation(async (): Promise<void> => {
        view.fingerprint = undefined;
        view.savedAt = undefined;
        await Promise.resolve();
    });
    const recordWritten = vi
        .fn<BackupState["recordWritten"]>()
        .mockImplementation(async (written: string, at: Date): Promise<void> => {
            view.fingerprint = written;
            view.savedAt = at;
            view.failedAt = undefined;
            await Promise.resolve();
        });
    const recordFailure = vi.fn<BackupState["recordFailure"]>().mockImplementation(async (at: Date): Promise<void> => {
        view.failedAt ??= at;
        await Promise.resolve();
    });
    const tryLock = vi.fn<BackupState["tryLock"]>().mockImplementation(async (): Promise<boolean> => {
        const free = !lock.held;
        lock.held = true;
        return await Promise.resolve(free);
    });
    const unlock = vi.fn<BackupState["unlock"]>().mockImplementation(async (): Promise<void> => {
        lock.held = false;
        await Promise.resolve();
    });
    return {
        state: { read, invalidate, recordWritten, recordFailure, tryLock, unlock },
        invalidate,
        read,
        recordWritten,
        recordFailure,
        tryLock,
        unlock,
    };
}

/** Requests for the backup page's write, recorded and doing nothing more: the write is its job's. */
export function createFakeBackupWrites(): FakeBackupWrites {
    const request = vi.fn<BackupWrites["request"]>().mockResolvedValue(undefined);
    return { writes: { request }, request };
}
