import { describe, expect, it } from "vitest";
import { REPLACE_ENTRY, THREAD_ENTRY } from "../../tests/support/changeFixtures.js";
import type { Change } from "../changes/index.js";
import { describeRefreshReason } from "./changeLog.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(describeRefreshReason, (): void => {
    it.for<readonly [string, Change, string]>([
        ["a thread a moderator changed", THREAD_ENTRY, "u/mod_user changed it"],
        ["a thread a moderator added", { ...THREAD_ENTRY, action: "added" }, "u/mod_user added it"],
        ["a thread a moderator resumed", { ...THREAD_ENTRY, action: "resumed" }, "u/mod_user resumed it"],
        ["an import", REPLACE_ENTRY, "u/other_mod imported it"],
        [
            "the restore after a reinstall",
            { ...REPLACE_ENTRY, source: "restore", moderator: undefined },
            "it was restored from the backup page",
        ],
        [
            "the config page's last revision, at the upgrade",
            { ...REPLACE_ENTRY, source: "configPage", moderator: undefined },
            "it came from stickymgr/config revision rev-7",
        ],
    ])("names who or what asked for the refresh of %s", TEST_OPTIONS, ([, entry, reason]): void => {
        expect.assertions(1);

        expect(describeRefreshReason(entry)).toBe(reason);
    });
});
