import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { fingerprint } from "../src/configuration/index.js";
import { threadToken } from "../src/ui/threads/fields/threadTokens.js";
import { it as devvitIt } from "./support/devvitTest.js";
import {
    deleteBody,
    endNowBody,
    managedWorld,
    MANAGED_REGULAR_MT as REGULAR_MT,
    readChanges,
    storedThread as stored,
} from "./support/harnessManagement.js";
import { readHarnessPostState } from "./support/harnessModeration.js";
import { silenceConsole } from "./support/silenceConsole.js";

const { name: configName } = REGULAR_MT;
const TEST_OPTIONS = { timeout: 5000 };
const STALE = { showToast: "regular-mt's live post changed. Nothing was saved. Reopen the thread to review it." };

// Devvit's RedisMock records watched keys but Exec runs every command even when one changed.
// Simulate the conflict only if the real transaction watched the affected hash.
function abortOnChange(key: string, change: () => Promise<void>): void {
    const watch = redis.watch.bind(redis);
    vi.spyOn(redis, "watch").mockImplementationOnce(
        async (...keys: readonly string[]): ReturnType<typeof redis.watch> => {
            const tx = await watch(...keys);
            const exec = tx.exec.bind(tx);
            vi.spyOn(tx, "exec").mockImplementationOnce(async (): ReturnType<typeof tx.exec> => {
                await change();
                if (!keys.includes(key)) {
                    return await exec();
                }
                await tx.discard();
                throw new Error("2 UNKNOWN: redis: transaction failed");
            });
            return tx;
        },
    );
}

describe("the post shown when confirming a lifecycle change", (): void => {
    devvitIt("refuses an ending that named no post once a post has appeared", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { world, postId } = await managedWorld([REGULAR_MT]);
        const response = await world.deliver(
            "/internal/forms/end-now",
            endNowBody(REGULAR_MT, null, { confirm: "end" }),
        );

        expect(response.body).toStrictEqual(STALE);
        await expect(stored(world.context, configName)).resolves.toStrictEqual(REGULAR_MT);
        await expect(readHarnessPostState(postId)).resolves.toHaveProperty("locked", false);
    });

    devvitIt(
        "checks a handover that starts between the post comparison and commit",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const { world, postId } = await managedWorld([REGULAR_MT]);
            const { livePosts } = rotationPorts(world.context);
            const handover = { oldPostId: postId, newPostId: "t3_new" };
            abortOnChange("PendingHandovers", async (): Promise<void> => {
                await livePosts.saveHandover(configName, handover);
            });
            const response = await world.deliver(
                "/internal/forms/delete-thread",
                deleteBody(REGULAR_MT, postId, "delete"),
            );

            expect(response.body).toStrictEqual(STALE);
            await expect(stored(world.context, configName)).resolves.toStrictEqual(REGULAR_MT);
            await expect(livePosts.handovers()).resolves.toStrictEqual({ [configName]: handover });
            await expect(readChanges(world.context, "thread")).resolves.toStrictEqual([]);
        },
    );

    devvitIt("rechecks the post after a rotation commits during an ending", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { world, postId } = await managedWorld([REGULAR_MT]);
        const { livePosts } = rotationPorts(world.context);
        abortOnChange("StickyPostStore", async (): Promise<void> => {
            await livePosts.set(configName, "t3_new");
        });
        const response = await world.deliver(
            "/internal/forms/end-now",
            endNowBody(REGULAR_MT, postId, { confirm: "end" }),
        );

        expect(response.body).toStrictEqual(STALE);
        await expect(stored(world.context, configName)).resolves.toStrictEqual(REGULAR_MT);
        await expect(livePosts.get(configName)).resolves.toBe("t3_new");
    });

    devvitIt.for([
        ["end-now", "end"],
        ["delete-thread", "delete"],
    ] as const)(
        "refuses a pre-upgrade %s form without post identity",
        TEST_OPTIONS,
        async ([route, confirm]): Promise<void> => {
            expect.assertions(3);

            silenceConsole("warn");
            const { world, postId } = await managedWorld([REGULAR_MT]);
            const answer = await world.deliver(`/internal/forms/${route}`, {
                thread: [threadToken(fingerprint(REGULAR_MT), configName)],
                confirm: [confirm],
            });

            expect(answer.body).toHaveProperty(["showForm", "name"], "threadsForm");
            await expect(stored(world.context, configName)).resolves.toStrictEqual(REGULAR_MT);
            await expect(readHarnessPostState(postId)).resolves.toHaveProperty("locked", false);
        },
    );
});
