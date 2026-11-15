import { vi } from "vitest";
import type { Mock } from "vitest";
import type { ChangeHistoryStore, MoveEntry } from "../../src/changes/index.js";
import type {
    ConfigPage,
    ConfigPageRevision,
    MigrationLog,
    RetiredMarker,
    RetirementRecord,
} from "../../src/configuration/index.js";

// The config page, the migration log and the retirement record, as the fake configuration ports keep them: in memory,
// reading back what was written.

// The account the app writes as.
const APP_ACCOUNT = "ukpol-sticky";

export interface FakeConfigPage {
    readonly page: ConfigPage;
    readonly exists: Mock<ConfigPage["exists"]>;
    readonly read: Mock<ConfigPage["read"]>;
    readonly writeNotice: Mock<ConfigPage["writeNotice"]>;
}

export interface FakeMigrationLog {
    readonly log: MigrationLog;
    readonly applied: Mock<MigrationLog["applied"]>;
    readonly record: Mock<MigrationLog["record"]>;
}

export interface FakeRetirementRecord {
    readonly record: RetirementRecord;
    readonly read: Mock<RetirementRecord["read"]>;
    readonly markRetired: Mock<RetirementRecord["markRetired"]>;
    readonly update: Mock<RetirementRecord["update"]>;
}

/** The config page's first revision, or none when the wiki has no such page. */
export type ConfigPageSeed = ConfigPageRevision | undefined;

/** A config page whose revisions start with `first`; each notice written adds one, by the app account. */
export function createFakeConfigPage(first: ConfigPageSeed): FakeConfigPage {
    const revisions: ConfigPageRevision[] = first === undefined ? [] : [first];
    const exists = vi
        .fn<ConfigPage["exists"]>()
        .mockImplementation(async (): Promise<boolean> => await Promise.resolve(revisions.length > 0));
    const read = vi
        .fn<ConfigPage["read"]>()
        .mockImplementation(
            async (): Promise<ConfigPageRevision | undefined> => await Promise.resolve(revisions.at(-1)),
        );
    const writeNotice = vi
        .fn<ConfigPage["writeNotice"]>()
        .mockImplementation(async (content: string): Promise<void> => {
            revisions.push({ content, revisionId: `rev-notice-${String(revisions.length)}`, authorName: APP_ACCOUNT });
            await Promise.resolve();
        });
    return { page: { exists, read, writeNotice }, exists, read, writeNotice };
}

/** A migration log that starts with `applied` recorded. */
export function createFakeMigrationLog(applied: readonly string[]): FakeMigrationLog {
    const recorded = new Set(applied);
    const readApplied = vi
        .fn<MigrationLog["applied"]>()
        .mockImplementation(async (): Promise<ReadonlySet<string>> => await Promise.resolve(new Set(recorded)));
    const record = vi.fn<MigrationLog["record"]>().mockImplementation(async (id: string): Promise<void> => {
        recorded.add(id);
        await Promise.resolve();
    });
    return { log: { applied: readApplied, record }, applied: readApplied, record };
}

/** What marking the page retired does beside storing the marker, as the adapter's transaction does. */
export type RetirementEffects = Readonly<{ changeHistory: ChangeHistoryStore; forgetRevisions: () => void }>;

/**
 * A retirement record starting with `marker` (none when undefined): marking the page retired stores the marker, adds
 * the move to the change history and forgets the config page's revision records, as the adapter's transaction does.
 */
export function createFakeRetirementRecord(
    marker: RetiredMarker | undefined,
    effects: RetirementEffects,
): FakeRetirementRecord {
    const stored: { marker: RetiredMarker | undefined } = { marker };
    const read = vi
        .fn<RetirementRecord["read"]>()
        .mockImplementation(async (): Promise<RetiredMarker | undefined> => await Promise.resolve(stored.marker));
    const markRetired = vi
        .fn<RetirementRecord["markRetired"]>()
        .mockImplementation(async (created: RetiredMarker, entry: MoveEntry): Promise<"already" | "marked"> => {
            if (stored.marker !== undefined) {
                return "already";
            }

            stored.marker = created;
            await effects.changeHistory.add(entry);
            effects.forgetRevisions();
            return "marked";
        });
    const update = vi
        .fn<RetirementRecord["update"]>()
        .mockImplementation(async (updated: RetiredMarker): Promise<void> => {
            stored.marker = updated;
            await Promise.resolve();
        });
    return { record: { read, markRetired, update }, read, markRetired, update };
}
