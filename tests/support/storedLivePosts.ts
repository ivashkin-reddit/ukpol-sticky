import type { ThreadConfig } from "../../src/configuration/index.js";
import type { Highlight } from "../../src/highlights/index.js";
import type { Ending, LivePosts } from "../../src/rotation/ports.js";
import type { Handover } from "../../src/rotation/views.js";
import { createFakeRotationPorts } from "./fakeRotationPorts.js";
import type { FakeRotationPorts } from "./fakeRotationPorts.js";

/** The live posts, handovers and endings an in-memory store holds, for tests to inspect. */
export interface LivePostStore {
    readonly livePostIds: Map<string, string>;
    readonly handovers: Map<string, Handover>;
    readonly endings: Map<string, Ending>;
}

type StoredLivePosts = Omit<
    LivePosts,
    | "forgetCommentCap"
    | "forgetOwnText"
    | "getCommentCap"
    | "getOwnText"
    | "ownTextRecords"
    | "setOwnText"
    | "storeCommentCap"
>;

const read = async <Value>(value: Value): Promise<Value> => await Promise.resolve(value);

/** Live post records, handovers and endings kept in maps, as Redis keeps them: what is written is read back. */
function createInMemoryLivePosts(
    livePostIds: Readonly<Record<string, string>>,
): Readonly<{ store: LivePostStore; livePosts: StoredLivePosts }> {
    const store: LivePostStore = {
        livePostIds: new Map(Object.entries(livePostIds)),
        handovers: new Map(),
        endings: new Map(),
    };
    return {
        store,
        livePosts: {
            all: async (): Promise<Record<string, string>> => await read(Object.fromEntries(store.livePostIds)),
            get: async (configName: string): Promise<string | undefined> =>
                await read(store.livePostIds.get(configName)),
            configNames: async (): Promise<string[]> =>
                await read([
                    ...new Set([...store.livePostIds.keys(), ...store.handovers.keys(), ...store.endings.keys()]),
                ]),
            set: async (configName: string, postId: string): Promise<void> => {
                await read(store.livePostIds.set(configName, postId));
            },
            clearMapping: async (name: string): Promise<void> => {
                await read(store.livePostIds.delete(name));
            },
            forget: async (configNames: readonly string[]): Promise<void> => {
                for (const configName of configNames) {
                    store.livePostIds.delete(configName);
                    store.handovers.delete(configName);
                    store.endings.delete(configName);
                }

                await read(undefined);
            },
            handovers: async (): Promise<Record<string, Handover>> => await read(Object.fromEntries(store.handovers)),
            saveHandover: async (configName: string, handover: Handover): Promise<void> => {
                await read(store.handovers.set(configName, handover));
            },
            forgetHandover: async (configName: string): Promise<void> => {
                await read(store.handovers.delete(configName));
            },
            endings: async (): Promise<Record<string, Ending>> => await read(Object.fromEntries(store.endings)),
            saveEnding: async (configName: string, ending: Ending): Promise<void> => {
                await read(store.endings.set(configName, ending));
            },
            forgetEnding: async (configName: string): Promise<void> => {
                await read(store.endings.delete(configName));
            },
        },
    };
}

/**
 * Rotation ports over `configs` whose live posts, handovers and endings are kept in memory, starting from `livePostIds`, with
 * `highlights` as the subreddit's highlights. Their methods are still mocks, so a test can fail one step; comment caps
 * stay plain mocks, and own text the fake rotation ports' own.
 */
export function createStoredRotationPorts(
    configs: readonly ThreadConfig[],
    livePostIds: Readonly<Record<string, string>>,
    highlights: readonly Highlight[] = [],
): Readonly<{ fakes: FakeRotationPorts; store: LivePostStore }> {
    const { store, livePosts } = createInMemoryLivePosts(livePostIds);
    return { fakes: createFakeRotationPorts(configs, livePosts, highlights), store };
}
