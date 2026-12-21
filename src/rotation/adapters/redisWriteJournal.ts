import { Ajv } from "ajv";
import type { RedisPort } from "../../platform/index.js";
import type { PendingWrite, WriteJournal } from "../ports.js";

const KEY = "PendingRedditWrites";
const schema = {
    type: "object",
    additionalProperties: false,
    required: ["attempt", "kind", "version", "started", "manual"],
    properties: {
        attempt: { type: "string" },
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
export function redisWriteJournal(redis: RedisPort<"hGet" | "hGetAll" | "hSetNX" | "hSet" | "hDel">): WriteJournal {
    return {
        read: async (name: string): Promise<PendingWrite | undefined> => {
            const stored = await redis.hGet(KEY, name);
            return stored === undefined ? undefined : decode(stored);
        },
        all: async (): Promise<Readonly<Record<string, PendingWrite>>> =>
            Object.fromEntries(
                Object.entries(await redis.hGetAll(KEY)).map(
                    ([name, raw]: readonly [string, string]): [string, PendingWrite] => [name, decode(raw)],
                ),
            ),
        claim: async (name: string, value: PendingWrite): Promise<boolean> =>
            (await redis.hSetNX(KEY, name, JSON.stringify(value))) === 1,
        store: async (name: string, value: PendingWrite): Promise<void> => {
            await redis.hSet(KEY, { [name]: JSON.stringify(value) });
        },
        clear: async (name: string): Promise<void> => {
            await redis.hDel(KEY, [name]);
        },
    };
}
