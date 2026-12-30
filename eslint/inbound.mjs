// The public menus and their private thread workflows are inbound adapters.
export const MENUS = ["threads", "status", "help", "pins"];
const ACTIVITIES = ["creation", "editing", "lifecycle", "imports", "recovery"];
export const UI = [...MENUS, ...ACTIVITIES, "forms", "fields", "shared"];

/** @type {import("eslint-plugin-boundaries").ElementDescriptors} */
export const inboundElements = [
    { type: "composition", pattern: "src/composition", partialMatch: false },
    { type: "server", pattern: "src/server", partialMatch: false },
];
for (const type of [...ACTIVITIES, "forms", "fields"]) {
    inboundElements.push({ type, pattern: `src/ui/threads/${type}`, partialMatch: false, exclusive: true });
}
for (const type of [...MENUS, "shared"]) {
    inboundElements.push({ type, pattern: `src/ui/${type}`, partialMatch: false, exclusive: true });
}

const modules = { element: { type: "module", fileInternalPath: "index.ts" } };
const menuEntries = { element: { type: MENUS, fileInternalPath: "index.ts" } };
const common = { element: { type: "shared" } };
const wiring = { element: { type: "composition", fileInternalPath: "index.ts" } };

/** @type {import("eslint-plugin-boundaries").DependenciesPolicy[]} */
export const inboundPolicies = [
    // Reporting at the application and I/O boundaries can classify failures. The classifier has no dependencies.
    {
        from: { element: { type: ["module", "adapters", "server", ...UI] } },
        allow: { to: { element: { type: "diagnostics", fileInternalPath: "index.ts" } } },
    },
    {
        from: { element: { type: "diagnostics" } },
        disallow: { to: { module: { origin: ["local", "external", "core"] } } },
    },

    // Only the composition root wires outbound adapters. It has no dependency on a handler.
    {
        from: { element: { type: "composition" } },
        allow: { to: [modules, { element: { type: ["adapters", "platform", "composition"] } }] },
    },
    {
        from: { element: { type: "server" } },
        allow: {
            to: [
                wiring,
                menuEntries,
                { element: { type: "server" } },
                { element: { type: "shared", fileInternalPath: "shownText.ts" } },
            ],
        },
    },
    // Devvit form types are needed at this seam. Live SDK clients stay in the server and outbound adapters.
    { from: { element: { type: UI } }, disallow: { to: { module: { source: "@devvit/*" } } } },
    {
        from: { element: { type: UI } },
        allow: {
            to: { module: { source: "@devvit/web" } },
            dependency: { kind: "type", source: "@devvit/web/shared" },
        },
    },
    {
        from: { element: { type: UI } },
        allow: { to: [{ element: { type: "module", fileInternalPath: "views.ts" } }, common] },
    },
    {
        from: { element: { type: [...MENUS, ...ACTIVITIES, "forms"] } },
        allow: { to: wiring, dependency: { kind: "type" } },
    },
    {
        from: { element: { type: "threads" } },
        allow: {
            to: [
                { element: { type: [...ACTIVITIES, "forms", "fields"] } },
                { element: { type: "help", fileInternalPath: "index.ts" } },
            ],
        },
    },
    { from: { element: { type: ACTIVITIES } }, allow: { to: { element: { type: ["forms", "fields"] } } } },
    { from: { element: { type: "forms" } }, allow: { to: { element: { type: "fields" } } } },
    // A draft checks for an existing backup first. The edit form can lead to a lifecycle confirmation.
    {
        from: { element: { type: "creation" } },
        allow: { to: { element: { type: "imports", fileInternalPath: "recovery.ts" } } },
    },
    {
        from: { element: { type: "editing" } },
        allow: { to: { element: { type: "lifecycle", fileInternalPath: "lifecycleViews.ts" } } },
    },
];
for (const type of UI) {
    inboundPolicies.push({ from: { element: { type } }, allow: { to: { element: { type } } } });
}
