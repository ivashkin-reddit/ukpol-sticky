import { describe, expect, it } from "vitest";
import { architectureFindings, TEST_OPTIONS } from "./support/architecture.js";
import type { ImportCase } from "./support/architecture.js";

function edge(rule: string, file: string, target: string): ImportCase {
    return { rule, file: `src/${file}.ts`, source: `export * from "${target}.js";` };
}

const FORBIDDEN_IMPORTS: readonly ImportCase[] = [
    edge("changes does not depend on delivery", "changes/changeHistory", "../notifications/index"),
    edge(
        "maintenance does not orchestrate moderator commands",
        "maintenance/application/jobs",
        "../../moderation/index",
    ),
    {
        rule: "domain cannot read files",
        file: "src/rotation/domain/rotationRules.ts",
        source: 'export { readFileSync } from "node:fs";',
    },
    edge("publication cannot schedule", "rotation/publication/threadRefresh", "../scheduling/refreshSchedule"),
    edge("jobs cannot invoke management", "rotation/scheduling/refreshCheck", "../management/lifecycle"),
    edge("refresh cannot call management", "rotation/rotation", "./management/lifecycle"),
    edge("status cannot run refreshes", "rotation/status/threadStatus", "../rotation"),
    edge("cleanup cannot use status", "rotation/cleanup/deletions", "../status/threadStatus"),
    edge("management cannot call cleanup", "rotation/management/lifecycle", "../cleanup/deletions"),
    edge("backups cannot migrate", "configuration/backups/backup", "../migration/retirement"),
    edge("changes cannot run backups", "configuration/changePath", "./backups/backup"),
    edge("internal imports skip the API", "rotation/publication/threadRefresh", "../index"),
    edge("ports cannot call use cases", "rotation/ports", "./rotation"),
    edge("adapters cannot call use cases", "rotation/adapters/redditPosts", "../rotation"),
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
        file: "src/server/triggers.ts",
        source: 'export { refreshThreadConfig } from "../rotation/rotation.js";',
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
        source: 'export { rotationPorts } from "../composition/index.js";',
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
    edge("jobs can use publication", "rotation/scheduling/refreshCheck", "../publication/threadRefresh"),
    edge("refresh uses scheduling", "rotation/rotation", "./scheduling/refreshSchedule"),
    edge("management can refresh", "rotation/management/lifecycle", "../rotation"),
    edge("cleanup can forget posts", "rotation/cleanup/deletions", "../rotation"),
    edge("status reads publication", "rotation/status/threadStatus", "../publication/publicationWindow"),
    edge("migration can back up", "configuration/migration/retirement", "../backups/backup"),
    edge("the API exposes use cases", "rotation/index", "./management/lifecycle"),
    edge("adapters implement ports", "rotation/adapters/redditPosts", "../ports"),
    edge("steps may share publication code", "rotation/publication/threadRefresh", "./ending"),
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
        file: "src/rotation/publication/threadRefresh.ts",
        source: 'export { placePost } from "../../highlights/index.js";',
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
        file: "src/composition/index.ts",
        source: 'export { redisLivePosts } from "../rotation/adapters/redisLivePosts.js";',
    },
    {
        rule: "the server imports the trigger handlers' event types",
        file: "src/server/requestBodies.ts",
        source: 'export type { ModActionEvent } from "./triggers.js";',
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
    'import type { ConfigurationPorts } from "../../configuration/index.js";',
    'export async function write(threadConfigStore: ConfigurationPorts["threadConfigStore"]): Promise<unknown> {',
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
            "src/configuration/changePath.ts",
            BEGIN_TRANSACTION.replace("../../configuration/index.js", "./ports.js"),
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
            "src/configuration/changePath.ts",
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
