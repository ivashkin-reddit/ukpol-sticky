import { describe, expect, it } from "vitest";
import { architectureFindings, TEST_OPTIONS } from "./support/architecture.js";

const STATUS = "src/rotation/application/status/threadStatus.ts";
const SETTINGS = "src/configuration/views.ts";

describe("read boundaries", (): void => {
    it.for([
        ["src/rotation/views.ts", 'export { rotateThreadNow as lookup } from "./application/management/lifecycle.js";'],
        [SETTINGS, 'export {changeThreadConfigs as load} from "./application/editing/changeThreadConfigs.js";'],
        [SETTINGS, 'export * from "./application/editing/changeThreadConfigs.js";'],
        [SETTINGS, 'export * as editing from "./application/editing/changeThreadConfigs.js";'],
        [SETTINGS, 'export {planChange} from "./application/evaluate.js";'],
        [STATUS, 'import {changeThreadConfigs as load} from "../../../configuration/index.js";'],
        [STATUS, 'export {pinToSlot} from "../../../highlights/index.js";'],
        [STATUS, 'import * as commands from "../../../configuration/index.js";'],
        [STATUS, 'export * from "../../../highlights/index.js";'],
    ] as const)("rejects %s %s", TEST_OPTIONS, async ([file, source]): Promise<void> => {
        expect.assertions(1);
        await expect(architectureFindings({ file, source, rule: "queries" })).resolves.toContain(
            "no-restricted-syntax",
        );
    });

    it.for([
        [SETTINGS, 'export type {ChangeOutcome} from "./application/editing/changeThreadConfigs.js";'],
        [SETTINGS, 'export {fingerprint as hash} from "./domain/fingerprint.js";'],
        [STATUS, 'import {getPin as pin,type ThreadConfig} from "../../../configuration/index.js";'],
        [STATUS, 'export {slotOf} from "../../../highlights/index.js";'],
    ] as const)("allows %s %s", TEST_OPTIONS, async ([file, source]): Promise<void> => {
        expect.assertions(1);
        await expect(architectureFindings({ file, source, rule: "queries" })).resolves.toStrictEqual([]);
    });
});

/** A transaction begun on the stored thread configs, as code holding configuration's ports would begin one. */
const BEGIN_TRANSACTION = [
    "export async function write(threadConfigStore: {begin:()=>Promise<unknown>}): Promise<unknown> {",
    "    return await threadConfigStore.begin();",
    "}",
].join("\n");

/** Read-only text built as a form field, as only src/ui/shared/shownText.ts may build it. */
const DISABLED_PARAGRAPH =
    'export const LIST = { type: "paragraph", name: "list", label: "List", defaultValue: "a", disabled: true };';

/** A case for the restricted syntax rules: what it is, the file it is linted as, its source, and the findings. */
type SyntaxCase = readonly [string, string, string, readonly string[]];

describe("the change path and shown text rules", (): void => {
    it.for<SyntaxCase>([
        [
            "a transaction on the thread configs begun outside the change path",
            "src/ui/threads/threads.ts",
            BEGIN_TRANSACTION,
            ["no-restricted-syntax"],
        ],
        [
            "the change path beginning one",
            "src/configuration/application/editing/changeThreadConfigs.ts",
            BEGIN_TRANSACTION,
            [],
        ],
        [
            "src/ui/shared/shownText.ts beginning one",
            "src/ui/shared/shownText.ts",
            BEGIN_TRANSACTION,
            ["no-restricted-syntax"],
        ],
        [
            "a disabled paragraph built outside src/ui/shared/shownText.ts",
            "src/ui/threads/threads.ts",
            DISABLED_PARAGRAPH,
            ["no-restricted-syntax"],
        ],
        [
            "a disabled string built outside src/ui/shared/shownText.ts",
            "src/ui/status/statusForm.ts",
            DISABLED_PARAGRAPH.replace('"paragraph"', '"string"'),
            ["no-restricted-syntax"],
        ],
        [
            "a disabled paragraph built in the change path",
            "src/configuration/application/editing/changeThreadConfigs.ts",
            DISABLED_PARAGRAPH,
            ["no-restricted-syntax"],
        ],
        ["src/ui/shared/shownText.ts building one", "src/ui/shared/shownText.ts", DISABLED_PARAGRAPH, []],
        [
            "an identity select, which is disabled but not text",
            "src/ui/threads/fields/threadFieldLayouts.ts",
            DISABLED_PARAGRAPH.replace('"paragraph"', '"select"'),
            [],
        ],
        [
            "an editable paragraph",
            "src/ui/threads/fields/threadFieldLayouts.ts",
            DISABLED_PARAGRAPH.replace("disabled: true", "disabled: false"),
            [],
        ],
    ])("finds %s", TEST_OPTIONS, async ([, file, source, findings]): Promise<void> => {
        expect.assertions(1);

        await expect(architectureFindings({ rule: "", file, source })).resolves.toStrictEqual(findings);
    });
});
