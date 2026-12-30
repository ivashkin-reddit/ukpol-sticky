import { describe, expect, it } from "vitest";
import { architectureFindings, TEST_OPTIONS } from "./support/architecture.js";
import type { ImportCase } from "./support/architecture.js";

function edge(rule: string, file: string, target: string): ImportCase {
    return { rule, file: `src/${file}.ts`, source: `export * from "${target}.js";` };
}

const FORBIDDEN_IMPORTS: readonly ImportCase[] = [
    edge("queries cannot alert", "configuration/application/queries/readForManagement", "../health/loadStoredConfigs"),
    edge(
        "editing cannot load for refresh",
        "configuration/application/editing/afterCommit",
        "../health/loadStoredConfigs",
    ),
    edge("migration cannot run follow-ups", "configuration/application/migration/retirement", "../editing/afterCommit"),
    {
        rule: "aliases cannot save from backup",
        file: "src/configuration/application/backups/backup.ts",
        source: 'import {changeThreadConfigs as load} from "../editing/changeThreadConfigs.js";',
    },
    edge(
        "status cannot save",
        "configuration/application/queries/threadConfigsStatus",
        "../editing/changeThreadConfigs",
    ),
    edge("backups cannot save", "configuration/application/backups/backup", "../editing/changeThreadConfigs"),
    edge("preview cannot publish", "rotation/application/status/preview", "../publication/threadRefresh"),
    edge("cleanup cannot refresh", "rotation/application/cleanup/deletions", "../rotation"),
    edge("maintenance cannot bypass its operations", "maintenance/application/jobs", "../../configuration/index"),
    edge("maintenance receives bound rotation operations", "maintenance/application/jobs", "../../rotation/index"),
    edge("changes does not depend on delivery", "changes/application/changeHistory", "../../notifications/index"),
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
    edge(
        "publication cannot schedule",
        "rotation/application/publication/threadRefresh",
        "../scheduling/refreshSchedule",
    ),
    edge("jobs cannot invoke management", "rotation/application/scheduling/refreshCheck", "../management/lifecycle"),
    edge("refresh cannot call management", "rotation/application/rotation", "./management/lifecycle"),
    edge("status cannot run refreshes", "rotation/application/status/threadStatus", "../rotation"),
    edge("cleanup cannot use status", "rotation/application/cleanup/deletions", "../status/threadStatus"),
    edge("management cannot call cleanup", "rotation/application/management/lifecycle", "../cleanup/deletions"),
    edge("backups cannot migrate", "configuration/application/backups/backup", "../migration/retirement"),
    edge("changes cannot run backups", "configuration/application/editing/changeThreadConfigs", "../backups/backup"),
    edge("internal imports skip the API", "rotation/application/publication/threadRefresh", "../../index"),
    edge("ports cannot call use cases", "rotation/ports", "./application/rotation"),
    edge("adapters cannot call use cases", "rotation/adapters/redditPosts", "../application/rotation"),
    {
        rule: "application code does not import its module's adapters",
        file: "src/rotation/application/rotation.ts",
        source: 'export { redisLivePosts } from "../adapters/redisLivePosts.js";',
    },
    {
        rule: "application code does not import Devvit's context types",
        file: "src/rotation/application/rotation.ts",
        source: 'export type { RedisPort } from "../../platform/index.js";',
    },
    {
        rule: "application code does not import Devvit",
        file: "src/rotation/application/rotation.ts",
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
        file: "src/configuration/application/health/loadStoredConfigs.ts",
        source: 'export { requestEveryThreadRefresh } from "../../../rotation/index.js";',
    },
    {
        rule: "changes does not import a module after it",
        file: "src/changes/application/changeHistory.ts",
        source: 'export type { Highlights } from "../../highlights/index.js";',
    },
    {
        rule: "highlights does not import rotation, which supplies its lock through a port",
        file: "src/highlights/application/pinToSlot.ts",
        source: 'export { holdLivePostLock } from "../../rotation/index.js";',
    },
    {
        rule: "notifications does not import the managed threads modules",
        file: "src/notifications/index.ts",
        source: 'export type { ThreadConfig } from "../configuration/index.js";',
    },
    {
        rule: "modules import each other only through index.ts",
        file: "src/rotation/application/rotation.ts",
        source: 'export { getThreadConfigs } from "../../configuration/application/health/loadStoredConfigs.js";',
    },
    {
        rule: "a module's interface does not expose its adapters",
        file: "src/rotation/index.ts",
        source: 'export { redisLivePosts } from "./adapters/redisLivePosts.js";',
    },
    {
        rule: "the edge cannot call private use cases",
        file: "src/server/triggers.ts",
        source: 'export { refreshThreadConfig } from "../rotation/application/rotation.js";',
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
        file: "src/rotation/application/rotation.ts",
        source: 'export { bindThreads } from "../../composition/index.js";',
    },
    {
        rule: "production code does not import test support",
        file: "src/rotation/application/rotation.ts",
        source: 'export { freezeTime } from "../../../tests/support/fakeClock.js";',
    },
    {
        rule: "production code does not import a co-located test",
        file: "src/rotation/application/rotation.ts",
        source: 'export * from "./rotation.test.js";',
    },
    {
        rule: "modules do not import the server",
        file: "src/rotation/application/rotation.ts",
        source: 'export { isJsonObject } from "../../server/requestBodies.js";',
    },
    {
        rule: "the server cannot import use cases",
        file: "src/server/requestBodies.ts",
        source: 'export { refreshThreadConfig } from "../rotation/application/rotation.js";',
    },
    {
        rule: "tests reach other modules only through their interfaces and adapters",
        file: "tests/support/defer.ts",
        source: 'export { getThreadConfigs } from "../../src/configuration/application/health/loadStoredConfigs.js";',
    },
];

const ALLOWED_IMPORTS: readonly ImportCase[] = [
    edge("jobs can use publication", "rotation/application/scheduling/refreshCheck", "../publication/threadRefresh"),
    edge("refresh uses scheduling", "rotation/application/rotation", "./scheduling/refreshSchedule"),
    edge("management can refresh", "rotation/application/management/lifecycle", "../rotation"),
    edge("status uses shared reads", "rotation/application/status/threadStatus", "../readPublicationWindow"),
    edge(
        "migration can apply the last edit",
        "configuration/application/migration/retirement",
        "../editing/changeThreadConfigs",
    ),
    edge(
        "committed settings can check counts",
        "configuration/application/editing/afterCommit",
        "../health/runningCount",
    ),
    edge("migration can back up", "configuration/application/migration/retirement", "../backups/backup"),
    edge("the API exposes use cases", "rotation/index", "./application/management/lifecycle"),
    edge("adapters implement ports", "rotation/adapters/redditPosts", "../ports"),
    edge("steps may share publication code", "rotation/application/publication/threadRefresh", "./ending"),
    {
        rule: "domain code takes types from an earlier module",
        file: "src/rotation/domain/rotationRules.ts",
        source: 'export type { ThreadConfig } from "../../configuration/index.js";',
    },
    {
        rule: "application code imports an earlier module's interface",
        file: "src/rotation/application/rotation.ts",
        source: 'export { getThreadConfigs } from "../../configuration/index.js";',
    },
    {
        rule: "highlights imports the changes module's interface",
        file: "src/highlights/application/pinToSlot.ts",
        source: 'export type { ChangeHistoryStore } from "../../changes/index.js";',
    },
    {
        rule: "rotation imports the highlights module's interface",
        file: "src/rotation/application/publication/threadRefresh.ts",
        source: 'export { placePost } from "../../../highlights/index.js";',
    },
    {
        rule: "application code imports its module's ports",
        file: "src/rotation/application/rotation.ts",
        source: 'export type { LivePosts } from "../ports.js";',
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
        file: "src/rotation/application/rotation.test.ts",
        source: 'export { createFakeRotationPorts } from "../../../tests/support/fakeRotationPorts.js";',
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
