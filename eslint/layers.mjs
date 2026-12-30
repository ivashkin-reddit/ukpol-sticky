// A dependency is a deliberate business relationship. Independent capabilities stay independent.
export const DEPENDENCIES = {
    access: [],
    changes: [],
    notifications: [],
    highlights: ["changes"],
    configuration: ["changes", "notifications"],
    rotation: ["configuration", "changes", "highlights", "notifications"],
    moderation: ["configuration", "rotation"],
    maintenance: ["configuration"],
};
export const CAPABILITY = `src/@(${Object.keys(DEPENDENCIES).join("|")})`;
// Each workflow can use its own files and the module's shared contracts. Other workflows are closed
// unless listed here. The module's public interface can export any use case.
export const WORKFLOWS = {
    configuration: {
        "application/backups/**": [],
        "application/restoration/**": [
            "application/backups/restore.ts",
            "application/backups/importing.ts",
            "application/editing/changeThreadConfigs.ts",
        ],
        "application/migration/**": [
            "application/backups/**",
            "application/editing/changeThreadConfigs.ts",
            "application/health/runningCount.ts",
        ],
        "application/editing/**": ["application/health/runningCount.ts"],
        "application/queries/**": [],
        "application/health/**": [],
    },
    rotation: {
        "application/publication/**": [],
        "application/scheduling/**": ["application/publication/**"],
        "application/rotation.ts": ["application/publication/**", "application/scheduling/**"],
        "application/status/**": [],
        "application/management/**": [
            "application/publication/**",
            "application/scheduling/**",
            "application/rotation.ts",
        ],
        "application/cleanup/**": [],
    },
};

const workflowFiles = [];
for (const [capability, workflows] of Object.entries(WORKFLOWS)) {
    for (const workflow of Object.keys(workflows)) {
        if (workflow.endsWith("/**")) {
            workflowFiles.push(`src/${capability}/${workflow.replace("/**", "/*.ts")}`);
        }
    }
}
// A directory is never a default permission to add another layer or private workflow.
/** @satisfies {import("eslint").Linter.Config} */
export const layerLayout = {
    files: [`${CAPABILITY}/**/*.ts`],
    ignores: [
        `${CAPABILITY}/@(index|views|ports).ts`,
        "src/highlights/limits.ts",
        `${CAPABILITY}/@(adapters|domain|application)/*.ts`,
        "src/configuration/codecs/*.ts",
        ...workflowFiles,
    ],
    rules: {
        "no-restricted-syntax": [
            "error",
            {
                selector: "Program",
                message: "Register the owning capability, layer and workflow before adding files here.",
            },
        ],
    },
};
