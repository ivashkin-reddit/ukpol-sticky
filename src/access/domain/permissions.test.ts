import { describe, it, expect } from "vitest";
import { canManagePosts } from "./permissions.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(canManagePosts, (): void => {
    it.for<readonly string[]>([["all"], ["posts"], ["wiki", "posts"]])(
        "lets a moderator with %j change posts",
        TEST_OPTIONS,
        (permissions: readonly string[]): void => {
            expect.assertions(1);

            expect(canManagePosts({ username: "mod_user", permissions })).toBe(true);
        },
    );

    it.for<readonly string[]>([[], ["wiki"], ["mail", "flair"]])(
        "refuses a moderator with %j",
        TEST_OPTIONS,
        (permissions: readonly string[]): void => {
            expect.assertions(1);

            expect(canManagePosts({ username: "mod_user", permissions })).toBe(false);
        },
    );
});
