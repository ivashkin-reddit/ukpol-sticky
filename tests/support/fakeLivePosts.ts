import { vi } from "vitest";
import type { Mock } from "vitest";
import type { LivePosts } from "../../src/rotation/ports.js";
import type { OwnTextRecord } from "../../src/rotation/views.js";

// The live posts of the fake rotation ports.

export interface FakeLivePosts {
    readonly all: Mock<LivePosts["all"]>;
    readonly get: Mock<LivePosts["get"]>;
    readonly configNames: Mock<LivePosts["configNames"]>;
    readonly set: Mock<LivePosts["set"]>;
    readonly clearMapping: Mock<LivePosts["clearMapping"]>;
    readonly forget: Mock<LivePosts["forget"]>;
    readonly getCommentCap: Mock<LivePosts["getCommentCap"]>;
    readonly storeCommentCap: Mock<LivePosts["storeCommentCap"]>;
    readonly forgetCommentCap: Mock<LivePosts["forgetCommentCap"]>;
    readonly handovers: Mock<LivePosts["handovers"]>;
    readonly saveHandover: Mock<LivePosts["saveHandover"]>;
    readonly forgetHandover: Mock<LivePosts["forgetHandover"]>;
    readonly endings: Mock<LivePosts["endings"]>;
    readonly saveEnding: Mock<LivePosts["saveEnding"]>;
    readonly forgetEnding: Mock<LivePosts["forgetEnding"]>;
    readonly ownTextRecords: Mock<LivePosts["ownTextRecords"]>;
    readonly getOwnText: Mock<LivePosts["getOwnText"]>;
    readonly setOwnText: Mock<LivePosts["setOwnText"]>;
    readonly forgetOwnText: Mock<LivePosts["forgetOwnText"]>;
}

/** Resolves to `value`: a fake live posts method's default, an empty store's answer. */
function resolving<Value>(value: Value): () => Promise<Value> {
    return async (): Promise<Value> => await Promise.resolve(value);
}

/**
 * Live posts whose methods are typed mocks: `stored`'s implementations, or an empty store's answers; own text is kept
 * in memory, so it reads back as set.
 */
export function createFakeLivePosts(stored: Partial<LivePosts>): FakeLivePosts {
    const ownText = new Map<string, OwnTextRecord>();
    return {
        all: vi.fn<LivePosts["all"]>(stored.all ?? resolving({})),
        get: vi.fn<LivePosts["get"]>(stored.get ?? resolving(undefined)),
        configNames: vi.fn<LivePosts["configNames"]>(stored.configNames ?? resolving([])),
        set: vi.fn<LivePosts["set"]>(stored.set ?? resolving(undefined)),
        clearMapping: vi.fn<LivePosts["clearMapping"]>(stored.clearMapping ?? resolving(undefined)),
        forget: vi.fn<LivePosts["forget"]>(stored.forget ?? resolving(undefined)),
        getCommentCap: vi.fn<LivePosts["getCommentCap"]>(stored.getCommentCap ?? resolving(undefined)),
        storeCommentCap: vi.fn<LivePosts["storeCommentCap"]>(stored.storeCommentCap ?? resolving(undefined)),
        forgetCommentCap: vi.fn<LivePosts["forgetCommentCap"]>(stored.forgetCommentCap ?? resolving(undefined)),
        handovers: vi.fn<LivePosts["handovers"]>(stored.handovers ?? resolving({})),
        saveHandover: vi.fn<LivePosts["saveHandover"]>(stored.saveHandover ?? resolving(undefined)),
        forgetHandover: vi.fn<LivePosts["forgetHandover"]>(stored.forgetHandover ?? resolving(undefined)),
        endings: vi.fn<LivePosts["endings"]>(stored.endings ?? resolving({})),
        saveEnding: vi.fn<LivePosts["saveEnding"]>(stored.saveEnding ?? resolving(undefined)),
        forgetEnding: vi.fn<LivePosts["forgetEnding"]>(stored.forgetEnding ?? resolving(undefined)),
        ownTextRecords: vi.fn<LivePosts["ownTextRecords"]>(
            async (): Promise<Readonly<Record<string, OwnTextRecord>>> =>
                await Promise.resolve(Object.fromEntries(ownText)),
        ),
        getOwnText: vi.fn<LivePosts["getOwnText"]>(
            async (postId: string): Promise<OwnTextRecord | undefined> => await Promise.resolve(ownText.get(postId)),
        ),
        setOwnText: vi.fn<LivePosts["setOwnText"]>(async (postId: string, record: OwnTextRecord): Promise<void> => {
            ownText.set(postId, record);
            await Promise.resolve();
        }),
        forgetOwnText: vi.fn<LivePosts["forgetOwnText"]>(async (postId: string): Promise<void> => {
            ownText.delete(postId);
            await Promise.resolve();
        }),
    };
}
