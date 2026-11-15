import { redis } from "@devvit/web/server";
import type { ThreadConfig } from "../../src/configuration/index.js";

// The stored thread configs as a test's starting state, written where the configuration adapter keeps them: the app
// stores them only through its change path, which a test that is not about changes has no need to go through.

/** Live state in every installed subreddit: the stored thread configs, as JSON. */
const CONFIG_STORAGE = "Configuration";

/** Stores `configs` as the thread configs, as a change through the change path would have. */
export async function seedThreadConfigs(configs: readonly ThreadConfig[]): Promise<void> {
    await redis.set(CONFIG_STORAGE, JSON.stringify(configs));
}
