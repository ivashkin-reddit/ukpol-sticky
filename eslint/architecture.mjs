import path from "node:path";
import { defineConfig } from "eslint/config";
import { createConfig } from "eslint-plugin-boundaries/config";
import { inboundElements, inboundPolicies, UI } from "./inbound.mjs";
import { CAPABILITY, DEPENDENCIES, WORKFLOWS, layerLayout } from "./layers.mjs";
import { readBoundaries } from "./readBoundaries.mjs";

// Architecture, as AGENTS.md ("Architecture") describes it, enforced by eslint-plugin-boundaries: every file under
// src and tests belongs to an element, and an import between elements is an error unless a policy below allows it.

/** @type {import("eslint-plugin-boundaries").ElementDescriptors} */
const ELEMENTS = [
    // Devvit's context types, for adapters and the edge only.
    { type: "platform", pattern: "src/platform", partialMatch: false, exclusive: true },
    // Each module's pure rules, its adapters, and the rest of it: application code, ports and its index.ts.
    { type: "codecs", pattern: "src/@(configuration)/codecs", capture: ["module"], partialMatch: false },
    { type: "domain", pattern: `${CAPABILITY}/domain`, capture: ["module"], partialMatch: false },
    { type: "adapters", pattern: `${CAPABILITY}/adapters`, capture: ["module"], partialMatch: false },
    { type: "module", pattern: CAPABILITY, capture: ["module"], partialMatch: false },
    ...inboundElements,
    { type: "tests", pattern: "tests", partialMatch: false },
];

const SAME_MODULE = { module: "{{from.element.captured.module}}" };
const INTERFACE = "index.ts";

/** @type {import("eslint-plugin-boundaries").DependenciesPolicy[]} */
const policies = [
    // Libraries are open to every file; Devvit is closed to domain and application code, below.
    { allow: { to: { module: { origin: ["external", "core"] } } } },
    {
        from: { element: { type: ["domain", "module", "codecs"] } },
        disallow: { to: { module: { source: "@devvit/*" } } },
        message: "Domain and application code do not depend on Devvit; an adapter does, behind a port.",
    },

    {
        from: { element: { type: "codecs" } },
        allow: { to: { element: { type: ["codecs", "domain"], captured: SAME_MODULE } } },
    },
    // Domain: its own module's domain files (and libraries other than Devvit).
    { from: { element: { type: "domain" } }, allow: { to: { element: { type: "domain", captured: SAME_MODULE } } } },
    // Application: its own module's domain and application code, never its adapters.
    {
        from: { element: { type: "module" } },
        allow: { to: { element: { type: ["domain", "module", "codecs"], captured: SAME_MODULE } } },
    },
    // Adapters implement ports and translate domain values. Only the composition root wires them to use cases.
    {
        from: { element: { type: "adapters" } },
        allow: {
            to: [
                { element: { type: ["adapters", "codecs", "domain"], captured: SAME_MODULE } },
                { element: { type: "module", captured: SAME_MODULE, fileInternalPath: "ports.ts" } },
                { element: { type: "platform" } },
            ],
        },
    },
    { from: { element: { type: "domain" } }, disallow: { to: { module: { origin: ["external", "core"] } } } },
    {
        from: { element: { type: "domain" } },
        allow: { to: { module: { source: ["date-fns", "date-fns/*", "@date-fns/utc", "lodash"] } } },
    },
    {
        from: {
            element: { type: "domain", captured: { module: "configuration" }, fileInternalPath: "fingerprint.ts" },
        },
        allow: { to: { module: { source: "node:crypto" } } },
    },
    {
        from: { element: { type: "domain", captured: { module: ["configuration", "rotation", "highlights"] } } },
        allow: {
            to: { element: { type: "module", captured: { module: "highlights" }, fileInternalPath: "limits.ts" } },
        },
    },
    {
        from: { element: { type: "module", captured: { module: "highlights" }, fileInternalPath: "limits.ts" } },
        disallow: { to: { module: { origin: ["local", "external", "core"] } } },
    },
    {
        from: {
            element: {
                type: "adapters",
                captured: { module: "rotation" },
                fileInternalPath: "redisAppliedThreadConfigs.ts",
            },
        },
        allow: {
            to: { element: { type: "codecs", captured: { module: "configuration" }, fileInternalPath: INTERFACE } },
        },
    },
    ...inboundPolicies,
];

// Adapters and pure rules see only declared types. Maintenance receives operations from composition.
for (const [moduleName, dependencies] of Object.entries(DEPENDENCIES)) {
    if (dependencies.length > 0) {
        const interfaces = {
            element: {
                type: "module",
                captured: { module: dependencies },
                fileInternalPath: INTERFACE,
            },
        };
        policies.push(
            {
                from: { element: { type: "module", captured: { module: moduleName } } },
                allow: { to: interfaces, ...(moduleName === "maintenance" ? { dependency: { kind: "type" } } : {}) },
            },
            {
                from: { element: { type: ["domain", "adapters"], captured: { module: moduleName } } },
                allow: { to: interfaces, dependency: { kind: "type" } },
            },
        );
    }
}

for (const [name, workflows] of Object.entries(WORKFLOWS)) {
    const application = { type: "module", captured: { module: name } };
    const targets = { ...application, fileInternalPath: Object.keys(workflows) };
    policies.push(
        { from: { element: application }, disallow: { to: { element: targets } } },
        {
            from: { element: { ...application, fileInternalPath: [INTERFACE, "views.ts"] } },
            allow: { to: { element: targets } },
        },
    );
    for (const [fileInternalPath, dependencies] of Object.entries(workflows)) {
        policies.push({
            from: { element: { ...application, fileInternalPath } },
            allow: {
                to: { element: { ...application, fileInternalPath: [fileInternalPath, ...dependencies] } },
            },
        });
    }
}

policies.push(
    // Re-entering the same module via its public API would bypass the workflow rules above.
    {
        from: { element: { type: "module" } },
        disallow: {
            to: { element: { type: "module", captured: SAME_MODULE, fileInternalPath: [INTERFACE, "views.ts"] } },
        },
    },
    {
        from: { element: { type: "module", fileInternalPath: "ports.ts" } },
        disallow: { to: { element: { type: "module", captured: SAME_MODULE } } },
    },
    // Production code never imports a test or test support...
    {
        disallow: { to: { file: { categories: "test" } } },
        message: "Production code may not import a test or test support ({{dependency.source}}).",
    },
    // ...while tests reach their own module's internals, other modules through their interfaces and adapters, the
    // edge, Devvit, and the shared test support.
    {
        from: { file: { categories: "test" } },
        allow: { to: { element: { type: "module", fileInternalPath: "ports.ts" } }, dependency: { kind: "type" } },
    },
    {
        from: { file: { categories: "test" } },
        allow: {
            to: [
                { element: { captured: SAME_MODULE } },
                { element: { type: "module", fileInternalPath: [INTERFACE, "views.ts"] } },
                { element: { type: ["adapters", "composition", "server", ...UI, "platform", "tests"] } },
                { module: { origin: ["external", "core"] } },
            ],
        },
    },
);

const ARCHITECTURE_FILES = ["src/**/*.ts", "tests/**/*.ts"];

const CHANGE_PATH = "src/configuration/application/editing/changeThreadConfigs.ts";
const SHOWN_TEXT = "src/ui/shared/shownText.ts";

/**
 * Only the change path writes the stored thread configs (INVARIANTS.md, "The change path writes every change"): a
 * transaction on the list begins nowhere else. The store's adapter and tests define and drive it.
 */
const CHANGE_PATH_RESTRICTION = {
    selector:
        "MemberExpression[property.name='begin']:matches([object.name='threadConfigStore'], [object.property.name='threadConfigStore'])",
    message:
        "Only the change path (src/configuration/application/editing/changeThreadConfigs.ts) begins a transaction on the thread configs; see INVARIANTS.md.",
};

/**
 * Read-only text is shownText's, so the UI route edge can lay it out for the Reddit apps, which draw a disabled
 * paragraph at one fixed size (src/server/clientLayout.ts). Identity selects are disabled too, but are not text.
 */
const SHOWN_TEXT_RESTRICTION = {
    selector:
        "ObjectExpression:has(> Property[key.name='disabled'][value.raw='true']):has(> Property[key.name='type'][value.value=/^(?:paragraph|string)$/])",
    message:
        "Build read-only text with shownText (src/ui/shared/shownText.ts): the UI route edge moves it into the description for the Reddit apps.",
};

// Handlers may receive request objects to wire ports, but must ask a capability to read its state.
const UI_STORAGE_RESTRICTION = {
    selector:
        ":matches(MemberExpression[property.name=/^(redis|reddit|scheduler|threadConfigStore|journal|livePosts)$/], MemberExpression[computed=true][property.value=/^(redis|reddit|scheduler|threadConfigStore|journal|livePosts)$/], ObjectPattern > Property[key.name=/^(redis|reddit|scheduler|threadConfigStore|journal|livePosts)$/])",
    message: "Use the owning capability's public read or command. Storage and Reddit clients stay behind its ports.",
};

const readerRules = [CHANGE_PATH_RESTRICTION, SHOWN_TEXT_RESTRICTION];
export const architecture = defineConfig(
    {
        rules: {
            // The module order keeps imports between modules one-way; this also covers files within a module.
            "import-x/no-cycle": "error",
        },
    },
    // ESLint keeps only the last setting of a rule for a file, so each file exempt from one restriction gets its own
    // block naming the restriction it keeps.
    {
        files: ["src/**/*.ts"],
        ignores: [CHANGE_PATH, SHOWN_TEXT, "**/*.test.ts"],
        rules: { "no-restricted-syntax": ["error", CHANGE_PATH_RESTRICTION, SHOWN_TEXT_RESTRICTION] },
    },
    { files: [CHANGE_PATH], rules: { "no-restricted-syntax": ["error", SHOWN_TEXT_RESTRICTION] } },
    {
        files: ["src/ui/**/*.ts"],
        ignores: [SHOWN_TEXT, "**/*.test.ts"],
        rules: {
            "no-restricted-syntax": ["error", CHANGE_PATH_RESTRICTION, SHOWN_TEXT_RESTRICTION, UI_STORAGE_RESTRICTION],
        },
    },
    {
        files: [SHOWN_TEXT],
        rules: { "no-restricted-syntax": ["error", CHANGE_PATH_RESTRICTION, UI_STORAGE_RESTRICTION] },
    },
    {
        files: ["src/*/domain/**/*.ts"],
        ignores: ["**/*.test.ts"],
        rules: {
            "no-restricted-syntax": [
                "error",
                CHANGE_PATH_RESTRICTION,
                SHOWN_TEXT_RESTRICTION,
                {
                    selector:
                        ":matches(CallExpression[callee.object.name='Date'][callee.property.name='now'], CallExpression[callee.object.name='Math'][callee.property.name='random'], NewExpression[callee.name='Date'][arguments.length=0], MemberExpression[object.name=/^(console|globalThis|process|crypto|performance)$/])",
                    message: "Pass time, identity and external observations to domain rules explicitly.",
                },
            ],
        },
    },
    {
        files: ["src/*/views.ts"],
        rules: {
            "no-restricted-syntax": ["error", ...readerRules, ...readBoundaries.views],
        },
    },
    {
        files: ["src/rotation/application/status/*.ts"],
        ignores: ["**/*.test.ts"],
        rules: {
            "no-restricted-syntax": ["error", ...readerRules, ...readBoundaries.status],
        },
    },
    layerLayout,
    {
        files: ARCHITECTURE_FILES,
        // eslint-plugin-boundaries resolves imports through eslint-module-utils, which reads this legacy setting.
        settings: { "import/resolver": { typescript: true } },
    },
    // createConfig registers the plugin, and accepts only its own settings and rules.
    createConfig({
        files: ARCHITECTURE_FILES,
        settings: {
            "boundaries/root-path": path.resolve(import.meta.dirname, ".."),
            "boundaries/elements": ELEMENTS,
            "boundaries/files": [
                { pattern: "**/*.test.ts", category: "test" },
                { pattern: "tests/**", category: "test" },
            ],
        },
        rules: {
            "boundaries/dependencies": [
                "error",
                {
                    checkAllOrigins: true,
                    // Also check imports between files of one element, so production code cannot import a
                    // co-located test.
                    checkInternals: true,
                    default: "disallow",
                    message:
                        "{{from.element.types.[0]}} code may not import {{dependency.source}} ({{to.element.types.[0]}}); see Architecture in AGENTS.md.",
                    policies,
                },
            ],
            "boundaries/no-ignored-dependencies": "error",
            "boundaries/no-unknown-dependencies": "error",
            "boundaries/no-unknown-files": "error",
        },
    }),
);
