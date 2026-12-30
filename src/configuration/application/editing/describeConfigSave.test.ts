import { expectTypeOf, describe, expect, it } from "vitest";
import { REPLACE_ENTRY, THREAD_ENTRY } from "../../../../tests/support/changeFixtures.js";
import type { ThreadEntry } from "../../../changes/index.js";
import type { ConfigSaveEntry, ChangeEffects } from "../../domain/changeEntry.js";
import type { ChangePlan } from "../../domain/threadChange.js";
import type { ListTransaction } from "../../ports.js";
import { describeRefreshReason, describeSaved } from "./describeConfigSave.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NO_EFFECTS: ChangeEffects = { refresh: [], stop: [], forget: [] };
/** A pin moved into slot 1, saved with a pause or a resume. */
const PIN_TO_SLOT_1 = { field: "slot", before: undefined, after: "1" };

/** The log line for a saved thread change, with `effects`. */
function savedLine(entry: ThreadEntry, effects: Partial<ChangeEffects>): string {
    return describeSaved({ kind: "planned", configs: [], entry, effects: { ...NO_EFFECTS, ...effects }, warnings: [] });
}

describe(describeSaved, (): void => {
    it("limits list commits to configuration entries", TEST_OPTIONS, (): void => {
        type Planned = Extract<ChangePlan, { kind: "planned" }>;
        type Committed = Parameters<ListTransaction["commit"]>[1];

        expectTypeOf<Planned["entry"]["kind"]>().toEqualTypeOf<"thread" | "replace">();
        expectTypeOf<Committed["kind"]>().toEqualTypeOf<"thread" | "replace">();
    });

    it.for<readonly [string, ThreadEntry, Partial<ChangeEffects>, string]>([
        [
            "a change, naming its fields",
            THREAD_ENTRY,
            { refresh: ["regular-mt"] },
            "u/mod_user changed thread config regular-mt: title, body; refresh planned.",
        ],
        [
            "a pause",
            { ...THREAD_ENTRY, action: "paused", fields: [] },
            { stop: ["regular-mt"] },
            "u/mod_user paused thread config regular-mt; stop planned.",
        ],
        [
            "a pause that saved other settings too, naming them",
            { ...THREAD_ENTRY, action: "paused", fields: [PIN_TO_SLOT_1] },
            { stop: ["regular-mt"] },
            "u/mod_user paused thread config regular-mt, and changed its pin; stop planned.",
        ],
        [
            "a resume that saved other settings too, naming them",
            { ...THREAD_ENTRY, action: "resumed", fields: [PIN_TO_SLOT_1] },
            { refresh: ["regular-mt"] },
            "u/mod_user resumed thread config regular-mt, and changed its pin; refresh planned.",
        ],
        [
            "a deletion, which cannot know whether the thread had a live post",
            { ...THREAD_ENTRY, action: "deleted", fields: [] },
            { forget: ["regular-mt"] },
            "u/mod_user deleted thread config regular-mt; any live post it had stays as it is.",
        ],
        [
            "an End now, whose request ends the live post itself",
            { ...THREAD_ENTRY, action: "ended", fields: [] },
            {},
            "u/mod_user ended thread config regular-mt; any live post it has is ended next.",
        ],
        [
            "an ending Sticky Manager made on its own, naming why",
            {
                ...THREAD_ENTRY,
                moderator: undefined,
                action: "ended",
                fields: [],
                endedBecause: { kind: "commentCap", commentCap: 2, sunset: false },
            },
            {},
            "Sticky Manager ended thread config regular-mt: it reached its comment cap of 2; any live post it has is ended next.",
        ],
    ])("says who saved %s, and what followed", TEST_OPTIONS, ([, entry, effects, line]): void => {
        expect.assertions(1);

        expect(savedLine(entry, effects)).toBe(line);
    });
});

describe(describeRefreshReason, (): void => {
    it.for<readonly [string, ConfigSaveEntry, string]>([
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
