import { describe, expect, it } from "vitest";
import { architectureFindings, TEST_OPTIONS } from "./support/architecture.js";

type Direction = readonly [string, string, string];
const BLOCKED: readonly Direction[] = [
    [
        "adapters cannot run another module's commands",
        "src/rotation/adapters/redisAppliedThreadConfigs.ts",
        "../../configuration/index.js",
    ],
    ["a codec cannot load a Devvit client", "src/configuration/codecs/schema.ts", "@devvit/web/server"],
    [
        "only applied settings use the storage codec",
        "src/rotation/adapters/redditPosts.ts",
        "../../configuration/codecs/index.js",
    ],
    ["rules cannot call a codec", "src/configuration/domain/threadChange.ts", "../codecs/schema.js"],
    [
        "codecs cannot run the change path",
        "src/configuration/codecs/schema.ts",
        "../application/editing/changeThreadConfigs.js",
    ],
    ["domain does not parse YAML", "src/configuration/domain/threadChange.ts", "yaml"],
    [
        "adapters cannot reach configuration workflows",
        "src/configuration/adapters/wikiConfigPage.ts",
        "../application/backups/backup.js",
    ],
    ["only pin rules share the limit", "src/changes/domain/changeRules.ts", "../../highlights/limits.js"],
    [
        "views may not import themselves",
        "src/configuration/application/editing/changeThreadConfigs.ts",
        "../../views.js",
    ],
    ["Status cannot take a command from rotation", "src/ui/status/status.ts", "../../rotation/index.js"],
    [
        "the editing menu cannot call configuration directly",
        "src/ui/threads/editing/editThread.ts",
        "../../../configuration/index.js",
    ],
    ["UI has no runtime binding access", "src/ui/status/status.ts", "../../composition/index.js"],
    ["UI cannot construct a writable port", "src/ui/threads/threads.ts", "../../composition/ports.js"],
    ["HTTP cannot reach port factories", "src/server/triggers.ts", "../composition/ports.js"],
    ["HTTP cannot run application commands", "src/server/triggers.ts", "../rotation/index.js"],
    ["HTTP cannot build Redis adapters", "src/server/app.ts", "../rotation/adapters/redisLivePosts.js"],
    ["domain cannot use SDK subpaths", "src/rotation/domain/rotationRules.ts", "@devvit/web/server"],
    [
        "application cannot use SDK subpaths",
        "src/configuration/application/editing/changeThreadConfigs.ts",
        "@devvit/web/shared",
    ],
    ["server cannot import composition internals", "src/server/app.ts", "../composition/contexts.js"],
    ["UI cannot use Devvit runtime exports", "src/ui/help/help.ts", "@devvit/web/shared"],
    ["UI cannot import platform clients", "src/ui/pins/pinForm.ts", "../../platform/index.js"],
    ["shared renderers cannot ask for adapters", "src/ui/shared/displayText.ts", "../../composition/index.js"],
    [
        "field layouts cannot ask for adapters",
        "src/ui/threads/fields/threadFieldLayouts.ts",
        "../../../composition/index.js",
    ],
    ["a field cannot call a form", "src/ui/threads/fields/threadFields.ts", "../forms/threadForms.js"],
    ["creation cannot submit imports", "src/ui/threads/creation/addThread.ts", "../imports/importThreads.js"],
    [
        "editing cannot bypass the lifecycle confirmation",
        "src/ui/threads/editing/editThread.ts",
        "../lifecycle/endNow.js",
    ],
    ["access stands alone", "src/access/application/authoriseManager.ts", "../../rotation/index.js"],
    ["capabilities cannot depend on access", "src/changes/application/changeHistory.ts", "../../access/index.js"],
    ["composition cannot import HTTP", "src/composition/index.ts", "../server/app.js"],
    [
        "configuration cannot depend on UI",
        "src/configuration/application/editing/changeThreadConfigs.ts",
        "../../../ui/threads/index.js",
    ],
    ["server goes through UI entry points", "src/server/uiRoutes.ts", "../ui/status/status.js"],
    ["HTTP cannot reach rotation internals", "src/server/app.ts", "../rotation/application/rotation.js"],
    ["UI cannot import a concrete adapter", "src/ui/status/status.ts", "../../changes/adapters/redisChangeHistory.js"],
    [
        "UI cannot import a private use case",
        "src/ui/threads/threads.ts",
        "../../configuration/application/editing/changeThreadConfigs.js",
    ],
    ["UI cannot call the SDK directly", "src/ui/status/status.ts", "@devvit/web/server"],
    ["UI cannot import the server", "src/ui/threads/threads.ts", "../../server/uiRoutes.js"],
    ["Status cannot open the thread editor", "src/ui/status/status.ts", "../threads/index.js"],
    ["the editor uses Help's interface", "src/ui/threads/threads.ts", "../help/help.js"],
    ["common UI cannot call workflows", "src/ui/shared/shownText.ts", "../threads/index.js"],
    ["shared thread forms cannot call a handler", "src/ui/threads/forms/threadForms.ts", "../creation/addThread.js"],
    ["lifecycle cannot reach the editor", "src/ui/threads/lifecycle/endNow.ts", "../editing/editThread.js"],
    ["access rules cannot call Reddit", "src/access/domain/permissions.ts", "../adapters/redditModerators.js"],
    [
        "module tests cannot bypass another module's private rules",
        "src/rotation/application/rotation.test.ts",
        "../../configuration/domain/threadConfig.js",
    ],
];
const ALLOWED: readonly Direction[] = [
    [
        "the applied settings reader uses the public codec",
        "src/rotation/adapters/redisAppliedThreadConfigs.ts",
        "../../configuration/codecs/index.js",
    ],
    [
        "configuration shares the highlight limit",
        "src/configuration/domain/threadConfig.ts",
        "../../highlights/limits.js",
    ],
    ["composition builds the access adapter", "src/composition/index.ts", "../access/adapters/redditModerators.js"],
    ["server dispatches through the public thread surface", "src/server/uiRoutes.ts", "../ui/threads/index.js"],
    ["thread menu uses Help's entry point", "src/ui/threads/threads.ts", "../help/index.js"],
    ["forms share read-only text", "src/ui/threads/forms/threadForms.ts", "../../shared/shownText.js"],
    ["Status uses rotation views", "src/ui/status/status.ts", "../../rotation/views.js"],
    ["creation can offer backup recovery", "src/ui/threads/creation/addThread.ts", "../imports/recovery.js"],
    [
        "editing can show a lifecycle confirmation",
        "src/ui/threads/editing/editThread.ts",
        "../lifecycle/lifecycleViews.js",
    ],
    ["UI tests reach their own handler", "src/ui/status/status.test.ts", "./status.js"],
];

describe("inbound adapters and composition", (): void => {
    it.for([
        "src/rotation/application/sideDoor/publish.ts",
        "src/rotation/random/file.ts",
        "src/configuration/quickImport.ts",
        "src/changes/application/unknown/read.ts",
    ])("rejects a file outside registered layers and workflows at %s", TEST_OPTIONS, async (file): Promise<void> => {
        expect.assertions(1);
        await expect(
            architectureFindings({ rule: "unregistered", file, source: "export const value = 1;" }),
        ).resolves.toContain("no-restricted-syntax");
    });

    it.for(["Date.now()", "new Date()", "Math.random()", "console.error(1)", "process.env"])(
        "rejects ambient domain input %s",
        TEST_OPTIONS,
        async (source): Promise<void> => {
            expect.assertions(1);
            await expect(
                architectureFindings({ rule: "domain", file: "src/rotation/domain/rotationRules.ts", source }),
            ).resolves.toContain("no-restricted-syntax");
        },
    );

    it("allows type-only imports of Devvit form types", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);
        await expect(
            architectureFindings({
                rule: "Devvit forms",
                file: "src/ui/help/help.ts",
                source: 'import type { UiResponse } from "@devvit/web/shared";',
            }),
        ).resolves.toStrictEqual([]);
    });

    it.for(BLOCKED)("blocks %s", TEST_OPTIONS, async ([rule, file, target]): Promise<void> => {
        expect.assertions(1);
        await expect(architectureFindings({ rule, file, source: `export * from "${target}";` })).resolves.toContain(
            "boundaries/dependencies",
        );
    });

    it.for(ALLOWED)("allows %s", TEST_OPTIONS, async ([rule, file, target]): Promise<void> => {
        expect.assertions(1);
        await expect(architectureFindings({ rule, file, source: `export * from "${target}";` })).resolves.toStrictEqual(
            [],
        );
    });

    it.for(["src/anotherForm.ts", "src/unregistered/ports.ts", "src/ui/anotherMenu/handler.ts"])(
        "requires an explicit home for %s",
        TEST_OPTIONS,
        async (file): Promise<void> => {
            expect.assertions(1);
            await expect(
                architectureFindings({ rule: "placement", file, source: "export const NAME = 1;" }),
            ).resolves.toContain("boundaries/no-unknown-files");
        },
    );

    it.for([
        "ports.threadConfigStore.read()",
        "ports.journal.all()",
        "const {journal}=ports",
        "context['reddit'].getCurrentUsername()",
        "ports.livePosts.handovers()",
        "context.redis.get('Configuration')",
        "context.reddit.getCurrentUsername()",
        "context.scheduler.listJobs()",
    ])("keeps %s behind a port and a use case", TEST_OPTIONS, async (source): Promise<void> => {
        expect.assertions(1);
        await expect(
            architectureFindings({ rule: "private storage", file: "src/ui/threads/threads.ts", source }),
        ).resolves.toContain("no-restricted-syntax");
    });
});
