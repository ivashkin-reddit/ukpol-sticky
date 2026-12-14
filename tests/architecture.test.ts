import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Lints imports that break the architecture, and imports it must keep allowing, through the project's own ESLint
// config; and code that writes the thread configs outside the change path. A dependency upgrade or config change that
// stops a rule from firing fails here rather than passing lint silently. Only the architecture rules run, without type
// information.

// Loading the full ESLint config (every plugin) takes seconds on a cold start; each case after that takes milliseconds.
const TEST_OPTIONS = { timeout: 30_000 };

const ARCHITECTURE_RULES = new Set([
    "boundaries/dependencies",
    "boundaries/no-ignored-dependencies",
    "boundaries/no-unknown-dependencies",
    "boundaries/no-unknown-files",
    "import-x/no-cycle",
    "no-restricted-syntax",
]);

const eslint = new ESLint({
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
    ruleFilter: ({ ruleId }: Readonly<{ ruleId: string }>): boolean => ARCHITECTURE_RULES.has(ruleId),
});

interface ImportCase {
    readonly rule: string;
    readonly file: string;
    readonly source: string;
}

/** The architecture rules that report `source`, linted as if it were the content of `file`. */
async function architectureFindings(importCase: ImportCase): Promise<string[]> {
    const results = await eslint.lintText(importCase.source, { filePath: importCase.file });
    const ruleIds: string[] = [];
    for (const result of results) {
        for (const message of result.messages) {
            if (message.ruleId !== null) {
                ruleIds.push(message.ruleId);
            }
        }
    }

    return ruleIds;
}

const FORBIDDEN_IMPORTS: readonly ImportCase[] = [
    {
        rule: "application code does not import its module's adapters",
        file: "src/rotation/rotation.ts",
        source: 'export { redisLivePosts } from "./adapters/redisLivePosts.js";',
    },
    {
        rule: "application code does not import Devvit's context types",
        file: "src/rotation/rotation.ts",
        source: 'export type { RedisPort } from "../platform/index.js";',
    },
    {
        rule: "application code does not import Devvit",
        file: "src/rotation/rotation.ts",
        source: 'export type { RedisClient } from "@devvit/web/server";',
    },
    {
        rule: "domain code does not import Devvit",
        file: "src/rotation/domain/rotationRules.ts",
        source: 'export type { RedisClient } from "@devvit/web/server";',
    },
    {
        rule: "domain code does not import its module's application code",
        file: "src/rotation/domain/rotationRules.ts",
        source: 'export type { LivePosts } from "../ports.js";',
    },
    {
        rule: "domain code takes only types from other modules",
        file: "src/rotation/domain/rotationRules.ts",
        source: 'export { getSchedule } from "../../configuration/index.js";',
    },
    {
        rule: "a module does not import a module after it",
        file: "src/configuration/storedConfigs.ts",
        source: 'export { requestEveryThreadRefresh } from "../rotation/index.js";',
    },
    {
        rule: "changes does not import a module after it",
        file: "src/changes/changeHistory.ts",
        source: 'export type { Highlights } from "../highlights/index.js";',
    },
    {
        rule: "highlights does not import rotation, which supplies its lock through a port",
        file: "src/highlights/pinToSlot.ts",
        source: 'export { holdLivePostLock } from "../rotation/index.js";',
    },
    {
        rule: "notifications does not import the managed threads modules",
        file: "src/notifications/index.ts",
        source: 'export type { ThreadConfig } from "../configuration/index.js";',
    },
    {
        rule: "modules import each other only through index.ts",
        file: "src/rotation/rotation.ts",
        source: 'export { getThreadConfigs } from "../configuration/storedConfigs.js";',
    },
    {
        rule: "a module's interface does not expose its adapters",
        file: "src/rotation/index.ts",
        source: 'export { redisLivePosts } from "./adapters/redisLivePosts.js";',
    },
    {
        rule: "the edge imports modules only through index.ts",
        file: "src/triggers.ts",
        source: 'export { refreshThreadConfig } from "./rotation/rotation.js";',
    },
    {
        rule: "an adapter does not import another module's adapters",
        file: "src/rotation/adapters/redditPosts.ts",
        source: 'export { redisConfigStore } from "../../configuration/adapters/redisConfigStore.js";',
    },
    {
        rule: "Devvit's context types import no module",
        file: "src/platform/index.ts",
        source: 'export type { ModeratorAlert } from "../notifications/index.js";',
    },
    {
        rule: "modules do not import the edge",
        file: "src/rotation/rotation.ts",
        source: 'export { rotationPorts } from "../composition.js";',
    },
    {
        rule: "production code does not import test support",
        file: "src/rotation/rotation.ts",
        source: 'export { freezeTime } from "../../tests/support/fakeClock.js";',
    },
    {
        rule: "production code does not import a co-located test",
        file: "src/rotation/rotation.ts",
        source: 'export * from "./rotation.test.js";',
    },
    {
        rule: "modules do not import the server",
        file: "src/rotation/rotation.ts",
        source: 'export { isJsonObject } from "../server/requestBodies.js";',
    },
    {
        rule: "the server imports modules only through index.ts",
        file: "src/server/requestBodies.ts",
        source: 'export { refreshThreadConfig } from "../rotation/rotation.js";',
    },
    {
        rule: "tests reach other modules only through their interfaces and adapters",
        file: "tests/support/defer.ts",
        source: 'export { getThreadConfigs } from "../../src/configuration/storedConfigs.js";',
    },
];

const ALLOWED_IMPORTS: readonly ImportCase[] = [
    {
        rule: "domain code takes types from an earlier module",
        file: "src/rotation/domain/rotationRules.ts",
        source: 'export type { ThreadConfig } from "../../configuration/index.js";',
    },
    {
        rule: "application code imports an earlier module's interface",
        file: "src/rotation/rotation.ts",
        source: 'export { getThreadConfigs } from "../configuration/index.js";',
    },
    {
        rule: "highlights imports the changes module's interface",
        file: "src/highlights/pinToSlot.ts",
        source: 'export type { ChangeHistoryStore } from "../changes/index.js";',
    },
    {
        rule: "rotation imports the highlights module's interface",
        file: "src/rotation/threadRefresh.ts",
        source: 'export { placePost } from "../highlights/index.js";',
    },
    {
        rule: "application code imports its module's ports",
        file: "src/rotation/rotation.ts",
        source: 'export type { LivePosts } from "./ports.js";',
    },
    {
        rule: "an adapter imports Devvit's context types",
        file: "src/rotation/adapters/redditPosts.ts",
        source: 'export type { RedisPort } from "../../platform/index.js";',
    },
    {
        rule: "the composition root builds adapters",
        file: "src/composition.ts",
        source: 'export { redisLivePosts } from "./rotation/adapters/redisLivePosts.js";',
    },
    {
        rule: "the server imports the trigger handlers' event types",
        file: "src/server/requestBodies.ts",
        source: 'export type { ModActionEvent } from "../triggers.js";',
    },
    {
        rule: "the server imports Devvit",
        file: "src/server/requestBodies.ts",
        source: 'export type { OnModActionRequest } from "@devvit/web/shared";',
    },
    {
        rule: "a test imports test support",
        file: "src/rotation/rotation.test.ts",
        source: 'export { createFakeRotationPorts } from "../../tests/support/fakeRotationPorts.js";',
    },
];

describe("architecture rules", (): void => {
    it.for(FORBIDDEN_IMPORTS)("report that $rule", TEST_OPTIONS, async (importCase: ImportCase): Promise<void> => {
        expect.assertions(1);

        await expect(architectureFindings(importCase)).resolves.toContain("boundaries/dependencies");
    });

    it.for(ALLOWED_IMPORTS)("allow that $rule", TEST_OPTIONS, async (importCase: ImportCase): Promise<void> => {
        expect.assertions(1);

        await expect(architectureFindings(importCase)).resolves.toStrictEqual([]);
    });
});

/** A transaction begun on the stored thread configs, as code holding configuration's ports would begin one. */
const BEGIN_TRANSACTION = [
    'import type { ConfigurationPorts } from "./configuration/index.js";',
    "export async function write(ports: ConfigurationPorts): Promise<unknown> {",
    "    return await ports.threadConfigStore.begin();",
    "}",
].join("\n");

/** Read-only text built as a form field, as only src/shownText.ts may build it. */
const DISABLED_PARAGRAPH =
    'export const LIST = { type: "paragraph", name: "list", label: "List", defaultValue: "a", disabled: true };';

/** A case for the restricted syntax rules: what it is, the file it is linted as, its source, and the findings. */
type SyntaxCase = readonly [string, string, string, readonly string[]];

describe("the change path and shown text rules", (): void => {
    it.for<SyntaxCase>([
        [
            "a transaction on the thread configs begun outside the change path",
            "src/threads.ts",
            BEGIN_TRANSACTION,
            ["no-restricted-syntax"],
        ],
        [
            "the change path beginning one",
            "src/configuration/changePath.ts",
            BEGIN_TRANSACTION.replace("./configuration/index.js", "./ports.js"),
            [],
        ],
        ["src/shownText.ts beginning one", "src/shownText.ts", BEGIN_TRANSACTION, ["no-restricted-syntax"]],
        [
            "a disabled paragraph built outside src/shownText.ts",
            "src/threads.ts",
            DISABLED_PARAGRAPH,
            ["no-restricted-syntax"],
        ],
        [
            "a disabled string built outside src/shownText.ts",
            "src/statusForm.ts",
            DISABLED_PARAGRAPH.replace('"paragraph"', '"string"'),
            ["no-restricted-syntax"],
        ],
        [
            "a disabled paragraph built in the change path",
            "src/configuration/changePath.ts",
            DISABLED_PARAGRAPH,
            ["no-restricted-syntax"],
        ],
        ["src/shownText.ts building one", "src/shownText.ts", DISABLED_PARAGRAPH, []],
        [
            "an identity select, which is disabled but not text",
            "src/threadFieldLayouts.ts",
            DISABLED_PARAGRAPH.replace('"paragraph"', '"select"'),
            [],
        ],
        [
            "an editable paragraph",
            "src/threadFieldLayouts.ts",
            DISABLED_PARAGRAPH.replace("disabled: true", "disabled: false"),
            [],
        ],
    ])("finds %s", TEST_OPTIONS, async ([, file, source, findings]): Promise<void> => {
        expect.assertions(1);

        await expect(architectureFindings({ rule: "", file, source })).resolves.toStrictEqual(findings);
    });
});
