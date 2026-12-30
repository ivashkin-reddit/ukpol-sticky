import { describe, expect, it, vi } from "vitest";
import { fingerprint } from "../../configuration/index.js";
import type { ThreadConfig } from "../../configuration/index.js";
import type { Management } from "../ports.js";
import { saveOrReview } from "./reviewStart.js";

const OPTIONS = { timeout: 1000 };
const ACTIVE: ThreadConfig = { name: "news", title: "News", enabled: true, body: "Body", maxComments: 5 };
const PAUSED = { ...ACTIVE, enabled: false };
const CHOICE = { inspect: false, review: undefined } as const;
const ADD = {
    change: { kind: "add", config: ACTIVE },
    expected: { kind: "none" },
    moderator: "mod",
    dropOwnText: false,
} as const;

function management(configs: readonly ThreadConfig[]): Management {
    return {
        appSlug: "app",
        subredditId: "t5_123",
        now: (): Date => new Date("2026-12-01T10:00:00Z"),
        read: async (): ReturnType<Management["read"]> =>
            await Promise.resolve({ kind: "readable", configs, listFingerprint: fingerprint(configs) }),
        conflict: async (_name, current): ReturnType<Management["conflict"]> =>
            await Promise.resolve({ kind: "conflict", current, lastChange: undefined }),
        save: vi.fn<Management["save"]>().mockResolvedValue({ kind: "unchanged" }),
        preview: async (): ReturnType<Management["preview"]> =>
            await Promise.resolve({
                effect: { kind: "publish" },
                pin: { kind: "none" },
                token: "version",
                title: "News",
                body: "Body",
                dates: [],
                held: undefined,
                cap: 5,
                lock: false,
                endNote: undefined,
                finalNote: undefined,
            }),
        live: vi.fn<Management["live"]>().mockResolvedValue(undefined),
        active: async (): ReturnType<Management["active"]> => await Promise.resolve([]),
    };
}
function edit(before: ThreadConfig, enabled = true): Parameters<typeof saveOrReview>[0] {
    return {
        change: { kind: "edit", configName: before.name, settings: { title: "Changed", enabled, maxComments: 5 } },
        expected: { kind: "thread", configName: before.name, fingerprint: fingerprint(before) },
        moderator: "mod",
        dropOwnText: false,
    } as const;
}
async function startToken(ports: Management): Promise<string> {
    const result = await saveOrReview(ADD, CHOICE, ports);
    if (result.kind !== "preview") {
        throw new Error("Missing start preview");
    }
    return result.data.token;
}

describe(saveOrReview, (): void => {
    it("saves edits to a running thread and pauses without a start review", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const ports = management([ACTIVE]);
        await saveOrReview(edit(ACTIVE), CHOICE, ports);
        await saveOrReview(edit(ACTIVE, false), CHOICE, ports);

        expect(ports.save).toHaveBeenNthCalledWith(1, edit(ACTIVE));
        expect(ports.save).toHaveBeenNthCalledWith(2, edit(ACTIVE, false));
    });

    it("refuses stale edits and recognises the same delivery twice", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const ports = management([ACTIVE]);

        await expect(saveOrReview(edit(PAUSED), CHOICE, ports)).resolves.toMatchObject({ kind: "conflict" });
        await expect(saveOrReview(ADD, CHOICE, ports)).resolves.toStrictEqual({ kind: "repeated" });
        expect(ports.save).not.toHaveBeenCalled();
    });

    it(
        "returns the conflicting thread for a stale preview even if its proposed values now match",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const current = { ...ACTIVE, title: "Changed" };
            const ports = management([current]);
            const outcome = await saveOrReview(edit(ACTIVE), { inspect: true, review: undefined }, ports);

            expect(outcome).toStrictEqual({ kind: "conflict", current, lastChange: undefined });
            expect(ports.save).not.toHaveBeenCalled();
        },
    );

    it("binds a start to the preview, list and caller and never saves inspection", OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        const ports = management([]);
        const review = await startToken(ports);
        const choice = { review, inspect: false };

        await expect(saveOrReview(ADD, { review, inspect: true }, ports)).resolves.toMatchObject({ kind: "preview" });
        await expect(saveOrReview({ ...ADD, moderator: "other" }, choice, ports)).resolves.toMatchObject({
            kind: "preview",
        });

        const preview = await ports.preview(ACTIVE);
        const changed = {
            ...ports,
            preview: async (): ReturnType<Management["preview"]> =>
                await Promise.resolve({ ...preview, token: "changed" }),
        };

        await expect(saveOrReview(ADD, choice, changed)).resolves.toMatchObject({ kind: "preview" });
        expect(ports.save).not.toHaveBeenCalled();

        await saveOrReview(ADD, choice, ports);

        expect(ports.save).toHaveBeenCalledExactlyOnceWith({
            ...ADD,
            expected: { kind: "list", fingerprint: fingerprint([]) },
        });
    });

    it("requires a review of an enabled Add regardless of the form", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const ports = management([]);
        const result = await saveOrReview(ADD, CHOICE, ports);

        expect(result.kind).toBe("preview");
        expect(ports.save).not.toHaveBeenCalled();
    });

    it.for([PAUSED, { ...PAUSED, ended: true }])(
        "checks a start from %j",
        OPTIONS,
        async (before: ThreadConfig): Promise<void> => {
            expect.assertions(2);

            const ports = management([before]);
            const result = await saveOrReview(edit(before), CHOICE, ports);

            expect(result.kind).toBe("preview");
            expect(ports.save).not.toHaveBeenCalled();
        },
    );
});
