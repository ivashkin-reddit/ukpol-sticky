import { canonicalJson, checkThreadConfigSchema, getPin, MAX_SLOT } from "../../configuration/codecs/index.js";
import type { Pin, ThreadConfig } from "../../configuration/index.js";
import type { RedisPort } from "../../platform/index.js";
import type { AppliedThreadConfigs } from "../ports.js";

// Live state in every installed subreddit, so the key stays stable: a hash from each thread config's name to the
// version of it that its last refresh applied, as JSON. A thread config matches that version by value, whatever order
// either's keys were written in: an import stores every thread config in the backup page's key order, while the version
// applied keeps the order it was stored in then.
const APPLIED_THREAD_CONFIGS = "AppliedThreadConfigsByName";
// Live state too: a hash from each thread config's name to the pin its live post was last placed for, as JSON, written
// when a refresh succeeds, and kept from the applied version a new one replaces while none is written.
const PINS_PLACED = "PinsPlacedByName";

export type AppliedThreadConfigsRedis = RedisPort<"hDel" | "hGet" | "hKeys" | "hSet" | "hSetNX">;

function parseJson(stored: string): unknown {
    try {
        return JSON.parse(stored);
    } catch {
        return undefined;
    }
}

/** The applied version recorded under `configName`, checked as the stored thread configs are. */
async function readApplied(redis: AppliedThreadConfigsRedis, configName: string): Promise<ThreadConfig | undefined> {
    const stored = await redis.hGet(APPLIED_THREAD_CONFIGS, configName);
    if (stored === undefined) {
        return undefined;
    }

    const check = checkThreadConfigSchema([parseJson(stored)]);
    if (check.kind === "invalid") {
        console.warn(
            `The applied version of thread config ${configName} cannot be read, so its pin is left as it is: ${check.errors}`,
        );
        return undefined;
    }

    return check.configs[0];
}

/** A stored pin, if it is one: none, the slot the last live post held, or a slot from 1 to MAX_SLOT. */
function parsePin(value: unknown): Pin | undefined {
    if (typeof value !== "object" || value === null || !("kind" in value)) {
        return undefined;
    }

    if (value.kind === "none" || value.kind === "keepSlot") {
        return { kind: value.kind };
    }

    const slot = value.kind === "slot" && "slot" in value ? value.slot : undefined;
    return typeof slot === "number" && Number.isInteger(slot) && slot >= 1 && slot <= MAX_SLOT
        ? { kind: "slot", slot }
        : undefined;
}

/** The pin recorded as placed under `configName`; undefined, warning, when it cannot be read. */
async function readPlaced(redis: AppliedThreadConfigsRedis, configName: string): Promise<Pin | undefined> {
    const stored = await redis.hGet(PINS_PLACED, configName);
    if (stored === undefined) {
        return undefined;
    }

    const pin = parsePin(parseJson(stored));
    if (pin === undefined) {
        console.warn(
            `The pin placed for thread config ${configName} cannot be read, so its applied version's pin is used.`,
        );
    }

    return pin;
}

/**
 * Before a new applied version replaces the old one: records the old one's pin as the pin placed, unless one is
 * recorded. Until a refresh records it (as after an upgrade from before it had its own record), the applied version's
 * pin is the pin placed, so a failed refresh's version must not take its place. Only if none is recorded meanwhile, so
 * a pin a refresh just recorded is never replaced.
 */
async function keepPinPlaced(redis: AppliedThreadConfigsRedis, configName: string): Promise<void> {
    if ((await redis.hGet(PINS_PLACED, configName)) !== undefined) {
        return;
    }

    const applied = await readApplied(redis, configName);
    if (applied !== undefined) {
        await redis.hSetNX(PINS_PLACED, configName, JSON.stringify(getPin(applied)));
    }
}

/** The version of each thread config that its last refresh applied, and the pin its live post was placed for. */
export function redisAppliedThreadConfigs(redis: AppliedThreadConfigsRedis): AppliedThreadConfigs {
    return {
        matches: async (config: ThreadConfig): Promise<boolean> => {
            const stored = await redis.hGet(APPLIED_THREAD_CONFIGS, config.name);
            return stored !== undefined && canonicalJson(parseJson(stored)) === canonicalJson(config);
        },
        record: async (config: ThreadConfig): Promise<void> => {
            await keepPinPlaced(redis, config.name);
            await redis.hSet(APPLIED_THREAD_CONFIGS, { [config.name]: JSON.stringify(config) });
        },
        readPinPlaced: async (configName: string): Promise<Pin | undefined> => {
            const placed = await readPlaced(redis, configName);
            if (placed !== undefined) {
                return placed;
            }

            const applied = await readApplied(redis, configName);
            return applied === undefined ? undefined : getPin(applied);
        },
        recordPinPlaced: async (configName: string, pin: Pin): Promise<void> => {
            await redis.hSet(PINS_PLACED, { [configName]: JSON.stringify(pin) });
        },
        configNames: async (): Promise<readonly string[]> => await redis.hKeys(APPLIED_THREAD_CONFIGS),
        forget: async (configNames: readonly string[]): Promise<void> => {
            if (configNames.length > 0) {
                await redis.hDel(APPLIED_THREAD_CONFIGS, [...configNames]);
                await redis.hDel(PINS_PLACED, [...configNames]);
            }
        },
    };
}
