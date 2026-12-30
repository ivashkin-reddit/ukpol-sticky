import { redis } from "@devvit/web/server";
import { describe, expect, vi } from "vitest";
import { changesPorts } from "../src/composition/ports.js";
import { onPostDelete } from "../src/server/triggers.js";
import { OWN_TEXT_ENTRY, THREAD_ENTRY } from "./support/changeFixtures.js";
import { HARNESS_CONTEXT } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";

const OPTIONS = { timeout: 5000 };
const THEN = "2026-11-30T08:00:00Z";
const LATER = "2026-12-01T08:00:00Z";
const CUTOFF = "2026-12-30T08:00:00Z";
const AFTER = "2026-12-30T08:00:02Z";
const LAST = "2026-12-31T08:00:02Z";
const HISTORY = "ChangeHistory";
const PENDING = "PendingDeletionIds";

describe("idle change history and deletion retries", (): void => {
    devvitIt("expire after thirty days without another write or hourly check", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        freezeDate(THEN);
        const history = changesPorts(HARNESS_CONTEXT);
        await history.add({ ...THREAD_ENTRY, at: new Date() });
        await history.queueCleanup("t3_old");

        vi.setSystemTime(new Date(CUTOFF));

        await expect(history.all()).resolves.toHaveLength(1);
        await expect(history.pendingCleanup()).resolves.toStrictEqual(["t3_old"]);

        vi.setSystemTime(new Date(AFTER));

        await expect(history.all()).resolves.toStrictEqual([]);
        await expect(history.pendingCleanup()).resolves.toStrictEqual([]);
    });

    devvitIt("redacting the only title keeps the original expiry", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        freezeDate(THEN);
        const history = changesPorts(HARNESS_CONTEXT);
        await history.add({ ...OWN_TEXT_ENTRY, at: new Date() });
        const deadline = await redis.expireTime(HISTORY);

        expect(deadline).toBeGreaterThan(0);

        vi.setSystemTime(new Date(LATER));
        await onPostDelete({ postId: OWN_TEXT_ENTRY.post.id }, HARNESS_CONTEXT);

        await expect(redis.expireTime(HISTORY)).resolves.toBe(deadline);
        await expect(history.all()).resolves.toHaveLength(1);

        vi.setSystemTime(new Date(AFTER));

        await expect(history.all()).resolves.toStrictEqual([]);
    });

    devvitIt("a new change and retry survive the previous deadline", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        freezeDate(THEN);
        const history = changesPorts(HARNESS_CONTEXT);
        await history.add({ ...THREAD_ENTRY, at: new Date() });
        await history.queueCleanup("t3_old");
        vi.setSystemTime(new Date(LATER));
        const recent = { ...OWN_TEXT_ENTRY, at: new Date() };
        await history.add(recent);
        await history.queueCleanup("t3_recent");

        vi.setSystemTime(new Date(AFTER));
        await history.prune(new Date());

        await expect(history.all()).resolves.toStrictEqual([recent]);
        await expect(history.pendingCleanup()).resolves.toStrictEqual(["t3_recent"]);

        vi.setSystemTime(new Date(LAST));

        await expect(history.all()).resolves.toStrictEqual([]);
        await expect(history.pendingCleanup()).resolves.toStrictEqual([]);
    });

    devvitIt(
        "pruning older stores sets the deadline from the newest member without renewing it",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            freezeDate(LATER);
            const history = changesPorts(HARNESS_CONTEXT);
            await redis.zAdd(
                HISTORY,
                { member: JSON.stringify(THREAD_ENTRY), score: THREAD_ENTRY.at.getTime() },
                { member: JSON.stringify({ ...THREAD_ENTRY, at: new Date(THEN) }), score: Date.parse(THEN) },
            );
            await redis.zAdd(PENDING, { member: "t3_older", score: Date.parse(THEN) });
            await history.prune(new Date());
            vi.setSystemTime(new Date(CUTOFF));
            await history.prune(new Date());

            await expect(history.all()).resolves.toHaveLength(1);
            await expect(history.pendingCleanup()).resolves.toStrictEqual(["t3_older"]);

            vi.setSystemTime(new Date(AFTER));

            await expect(history.all()).resolves.toStrictEqual([]);
            await expect(history.pendingCleanup()).resolves.toStrictEqual([]);
        },
    );
});
