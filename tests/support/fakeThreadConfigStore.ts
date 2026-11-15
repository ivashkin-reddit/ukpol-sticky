import { vi } from "vitest";
import type { Mock } from "vitest";
import { fingerprint } from "../../src/configuration/index.js";
import type { ListRead, ListTransaction, ThreadConfig, ThreadConfigStore } from "../../src/configuration/index.js";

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
}

/** What the fake store starts with: a list, none, or a list that cannot be read and why. */
export type StoredListSeed = Readonly<{ configs?: readonly ThreadConfig[]; unreadable?: string }>;

/**
 * A thread config store over a list kept in memory: a read shows the list and the fingerprint of its JSON, as the
 * adapter fingerprints the stored text; a commit stores the list.
 */
export function createFakeThreadConfigStore(seed: StoredListSeed): FakeThreadConfigStore {
    const state: { configs: readonly ThreadConfig[] | undefined; unreadable: string | undefined } = {
        configs: seed.configs,
        unreadable: seed.unreadable,
    };
    const readNow = (): ListRead => {
        if (state.unreadable !== undefined) {
            return {
                list: { kind: "unreadable", reason: state.unreadable },
                listFingerprint: fingerprint("unreadable"),
            };
        }

        return state.configs === undefined
            ? { list: { kind: "absent" }, listFingerprint: fingerprint(null) }
            : {
                  list: { kind: "readable", configs: state.configs },
                  listFingerprint: fingerprint(JSON.stringify(state.configs)),
              };
    };
    const setStored = (configs: readonly ThreadConfig[]): void => {
        state.configs = configs;
        state.unreadable = undefined;
    };
    const commit = vi
        .fn<ListTransaction["commit"]>()
        .mockImplementation(async (configs: readonly ThreadConfig[]): Promise<"committed" | "conflict"> => {
            setStored(configs);
            return await Promise.resolve("committed");
        });
    const abandon = vi.fn<ListTransaction["abandon"]>().mockResolvedValue(undefined);
    const read = vi
        .fn<ThreadConfigStore["read"]>()
        .mockImplementation(async (): Promise<ListRead> => await Promise.resolve(readNow()));
    const begin = vi
        .fn<ThreadConfigStore["begin"]>()
        .mockImplementation(
            async (): Promise<ListTransaction> => await Promise.resolve({ ...readNow(), commit, abandon }),
        );
    return {
        store: { begin, read },
        begin,
        read,
        commit,
        abandon,
        stored: (): readonly ThreadConfig[] | undefined => state.configs,
        setStored,
    };
}
