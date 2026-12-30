import { vi } from "vitest";
import type { Mock } from "vitest";
import type { Change, ChangeHistoryStore } from "../../src/changes/index.js";
import { fingerprint } from "../../src/configuration/index.js";
import type { ThreadConfig } from "../../src/configuration/index.js";
import type { ListRead, ListTransaction, ThreadConfigStore } from "../../src/configuration/ports.js";

// The stored thread configs as the fake configuration ports keep them: in memory, read back as stored.

export interface FakeThreadConfigStore {
    readonly store: ThreadConfigStore;
    readonly begin: Mock<ThreadConfigStore["begin"]>;
    readonly read: Mock<ThreadConfigStore["read"]>;
    /** One mock shared by every transaction: it stores the list, as the transaction would. */
    readonly commit: Mock<ListTransaction["commit"]>;
    readonly abandon: Mock<ListTransaction["abandon"]>;
    /** The list stored now; undefined while none is stored, or the stored one cannot be read. */
    readonly stored: () => readonly ThreadConfig[] | undefined;
    /** Stores `configs`, as another invocation's change would. */
    readonly setStored: (configs: readonly ThreadConfig[]) => void;
    /** The fingerprint a read gives now. */
    readonly listFingerprint: () => string;
}

/**
 * What the fake store starts with: a list, none, or a list that cannot be read and why; how many commits answer
 * "conflict" first, as when other changes land in between; and the change history a commit adds its entry to.
 */
export type StoredListSeed = Readonly<{
    configs?: readonly ThreadConfig[];
    unreadable?: string;
    conflicts?: number;
    changeHistory?: ChangeHistoryStore;
}>;

/** The fake store's list, as Redis would hold it. */
interface StoredState {
    configs: readonly ThreadConfig[] | undefined;
    unreadable: string | undefined;
    conflictsLeft: number;
}

/** A read of the list as it is stored now. */
function readState(state: Readonly<StoredState>): ListRead {
    if (state.unreadable !== undefined) {
        return { list: { kind: "unreadable", reason: state.unreadable }, listFingerprint: fingerprint("unreadable") };
    }

    return state.configs === undefined
        ? { list: { kind: "absent" }, listFingerprint: fingerprint(null) }
        : {
              list: { kind: "readable", configs: state.configs },
              listFingerprint: fingerprint(JSON.stringify(state.configs)),
          };
}

/** A commit that stores the list when `take` lets it, adding its entry; "conflict" when `take` refuses. */
function committing(
    take: (configs: readonly ThreadConfig[], entry: Change) => boolean,
    changeHistory: ChangeHistoryStore | undefined,
): Mock<ListTransaction["commit"]> {
    return vi
        .fn<ListTransaction["commit"]>()
        .mockImplementation(
            async (configs: readonly ThreadConfig[], entry: Change): Promise<"committed" | "conflict"> => {
                if (!take(configs, entry)) {
                    return "conflict";
                }

                await changeHistory?.add(entry);
                return "committed";
            },
        );
}

/**
 * A thread config store over a list kept in memory: a read shows the list and the fingerprint of its JSON, as the
 * adapter fingerprints the stored text; a commit stores the list and adds its entry, as the transaction does.
 */
export function createFakeThreadConfigStore(seed: StoredListSeed): FakeThreadConfigStore {
    const state: StoredState = {
        configs: seed.configs,
        unreadable: seed.unreadable,
        conflictsLeft: seed.conflicts ?? 0,
    };
    const readNow = (): ListRead => readState(state);
    let webSaved = false;
    const setStored = (configs: readonly ThreadConfig[], webSave = true): void => {
        webSaved ||= webSave;
        state.configs = configs;
        state.unreadable = undefined;
    };
    // A conflict while any are left, as when another change lands first; otherwise the list is stored.
    const take = (configs: readonly ThreadConfig[], entry: Change): boolean => {
        if (state.conflictsLeft > 0) {
            state.conflictsLeft -= 1;
            return false;
        }

        setStored(configs, entry.kind !== "replace" || entry.source !== "configPage");
        return true;
    };
    const commit = committing(take, seed.changeHistory);
    const abandon = vi.fn<ListTransaction["abandon"]>().mockResolvedValue(undefined);
    const read = vi
        .fn<ThreadConfigStore["read"]>()
        .mockImplementation(async (): Promise<ListRead> => await Promise.resolve(readNow()));
    const begin = vi.fn<ThreadConfigStore["begin"]>().mockImplementation(
        async (): Promise<ListTransaction> =>
            await Promise.resolve({
                ...readNow(),
                hasWebSave: async (): Promise<boolean> => await Promise.resolve(webSaved),
                commit,
                abandon,
            }),
    );
    return {
        store: { begin, read },
        begin,
        read,
        commit,
        abandon,
        stored: (): readonly ThreadConfig[] | undefined => state.configs,
        setStored,
        listFingerprint: (): string => readNow().listFingerprint,
    };
}
