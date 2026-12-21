import { Ajv } from "ajv";
import type { RedisPort } from "../../platform/index.js";
import { PUBLICATION_PERIOD_MS, MAX_POSTS } from "../domain/publicationRules.js";
import type { PublicationWindow, PendingWrite, WriteJournal } from "../ports.js";

export const PENDING_WRITES = "PendingRedditWrites";
const schema = {
    type: "object",
    additionalProperties: false,
    required: ["attempt", "kind", "version", "started", "manual"],
    properties: {
        attempt: { type: "string" },
        content: { type: "string" },
        kind: { type: "string", enum: ["post", "endNote", "finalNote"] },
        version: { type: "string" },
        started: { type: "integer" },
        manual: { type: "boolean" },
        parent: { type: "string" },
        slot: { type: "integer" },
        result: { type: "string" },
    },
};
const valid = new Ajv().compile<PendingWrite>(schema);
function decode(raw: string): PendingWrite {
    const value: unknown = JSON.parse(raw);
    if (!valid(value)) {
        throw new TypeError("Unreadable pending Reddit write. Check Reddit before retrying.");
    }
    return value;
}

const validWindow = new Ajv().compile<PublicationWindow>({
    type: "object",
    required: ["posts", "held"],
    additionalProperties: false,
    properties: {
        held: { type: "boolean" },
        posts: {
            type: "array",
            maxItems: MAX_POSTS,
            items: {
                type: "object",
                additionalProperties: false,
                required: ["attempt", "started"],
                properties: { attempt: { type: "string" }, started: { type: "integer" } },
            },
        },
    },
});
// Keep a held check through two hourly repair opportunities if the scheduler loses the job.
const HELD_TTL = 7_200_000;
export function redisWriteJournal(
    redis: RedisPort<"get" | "del" | "set" | "hGet" | "hGetAll" | "hSetNX" | "hSet" | "hDel">,
): WriteJournal {
    return {
        window: async (name: string): Promise<PublicationWindow> => {
            const raw = await redis.get(`PublicationWindow:${name}`);
            if (raw === undefined) {
                return { held: false, posts: [] };
            }
            const state: unknown = JSON.parse(raw);
            if (!validWindow(state)) {
                throw new TypeError("Unreadable automatic publication window.");
            }
            return state;
        },
        saveWindow: async (name: string, value: PublicationWindow | undefined): Promise<void> => {
            const key = `PublicationWindow:${name}`;
            if (value === undefined) {
                await redis.del(key);
                return;
            }
            await redis.set(key, JSON.stringify(value), {
                expiration: new Date(Date.now() + (value.held ? HELD_TTL : PUBLICATION_PERIOD_MS)),
            });
        },
        read: async (name: string): Promise<PendingWrite | undefined> => {
            const stored = await redis.hGet(PENDING_WRITES, name);
            return stored === undefined ? undefined : decode(stored);
        },
        all: async (): Promise<Readonly<Record<string, PendingWrite>>> =>
            Object.fromEntries(
                Object.entries(await redis.hGetAll(PENDING_WRITES)).map(
                    ([name, raw]: readonly [string, string]): [string, PendingWrite] => [name, decode(raw)],
                ),
            ),
        claim: async (name: string, value: PendingWrite): Promise<boolean> =>
            (await redis.hSetNX(PENDING_WRITES, name, JSON.stringify(value))) === 1,
        store: async (name: string, value: PendingWrite): Promise<void> => {
            await redis.hSet(PENDING_WRITES, { [name]: JSON.stringify(value) });
        },
        clear: async (name: string): Promise<void> => {
            await redis.hDel(PENDING_WRITES, [name]);
        },
    };
}
