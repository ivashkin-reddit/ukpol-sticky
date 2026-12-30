import { ESLint } from "eslint";

// Lints imports that break the architecture, and imports it must keep allowing, through the project's own ESLint
// config; and code that writes the thread configs outside the change path. A dependency upgrade or config change that
// stops a rule from firing fails here rather than passing lint silently. Only the architecture rules run, without type
// information.

// Loading the full ESLint config (every plugin) takes seconds on a cold start; each case after that takes milliseconds.
const LOAD_CONFIG_TIMEOUT_MS = 30_000;
export const TEST_OPTIONS = { timeout: LOAD_CONFIG_TIMEOUT_MS };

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

export interface ImportCase {
    readonly rule: string;
    readonly file: string;
    readonly source: string;
}

/** The architecture rules that report `source`, linted as if it were the content of `file`. */
export async function architectureFindings(importCase: ImportCase): Promise<string[]> {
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
