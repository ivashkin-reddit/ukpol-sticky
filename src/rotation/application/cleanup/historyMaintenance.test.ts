import { describe, it, expect, vi } from "vitest";
import { createStoredRotationPorts } from "../../../../tests/support/storedLivePosts.js";
import { cleanDeleted, maintainHistory } from "./historyMaintenance.js";

const OPTIONS = { timeout: 1000 };

describe("deletion and idle maintenance", (): void => {
    it(
        "defers cleanup under contention and keeps the successor after a concurrent handover",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { fakes, store } = createStoredRotationPorts([], { one: "t3_old" });
            store.handovers.set("one", { oldPostId: "t3_old", newPostId: "t3_new", slot: 2 });
            await fakes.ports.threadLocks.tryLock("one");

            await expect(cleanDeleted("t3_old", fakes.ports)).rejects.toThrow("waiting for thread config one");
            expect(fakes.changeHistory.store.queueCleanup).toHaveBeenCalledExactlyOnceWith("t3_old");

            store.livePostIds.set("one", "t3_new");
            await fakes.ports.threadLocks.unlock("one");
            await cleanDeleted("t3_old", fakes.ports);

            expect(store.livePostIds.get("one")).toBe("t3_new");
            expect(store.handovers.get("one")).toStrictEqual({ newPostId: "t3_new", slot: 2 });
        },
    );

    it("remembers a failed cleanup by ID and retries at the next idle check", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { fakes } = createStoredRotationPorts([], {});
        const history = fakes.changeHistory.store;
        const issue = new Error("conflict");
        fakes.changeHistory.removePostTitle.mockRejectedValueOnce(issue);

        await expect(cleanDeleted("t3_example", fakes.ports)).rejects.toBe(issue);
        expect(history.queueCleanup).toHaveBeenCalledExactlyOnceWith("t3_example");

        vi.mocked(history.pendingCleanup).mockResolvedValue(["t3_example"]);
        const now = new Date();
        await maintainHistory(fakes.ports, now);

        expect(history.prune).toHaveBeenCalledExactlyOnceWith(now);
        expect(history.cleaned).toHaveBeenCalledExactlyOnceWith("t3_example");
    });

    it("rechecks the editor under the lock before clearing attribution", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { fakes } = createStoredRotationPorts([], { one: "t3_edited" });
        const { livePosts } = fakes;
        const now = new Date("2026-12-30T12:00:00Z");
        const edited = "t3_edited";
        const removed = "t3_removed";
        const old = { configName: "one", moderator: "first", at: new Date("2026-11-01T10:00:00Z") };
        livePosts.ownTextRecords.mockResolvedValue({ [edited]: old, [removed]: old });
        livePosts.getOwnText.mockImplementation(
            async (id: string): Promise<typeof old | undefined> =>
                await Promise.resolve(id === edited ? { ...old, moderator: "second", at: now } : undefined),
        );
        await maintainHistory(fakes.ports, now);

        expect(livePosts.getOwnText).toHaveBeenCalledWith(edited);
        expect(livePosts.getOwnText).toHaveBeenCalledWith(removed);
        expect(livePosts.setOwnText).not.toHaveBeenCalled();
    });

    it("keeps a deleted end note retired across redelivery", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { fakes, store } = createStoredRotationPorts([], {});
        store.handovers.set("one", { oldPostId: "t3_old", newPostId: "t3_new", endNoteId: "t1_note" });
        store.endings.set("two", { postId: "t3_other", finalNote: "Template", finalNoteId: "t1_other" });
        await cleanDeleted("t1_note", fakes.ports);
        await cleanDeleted("t1_note", fakes.ports);

        expect(store.handovers.get("one")).toStrictEqual({
            oldPostId: "t3_old",
            newPostId: "t3_new",
            endNoteId: undefined,
            noteDeleted: true,
        });
        expect(store.endings.get("two")?.finalNoteId).toBe("t1_other");
    });
});
