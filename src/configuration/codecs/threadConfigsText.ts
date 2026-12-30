import { compact } from "lodash";
import { isAlias, isNode, parseAllDocuments, visit } from "yaml";
import type { ThreadConfig } from "../domain/threadConfig.js";
import type { ConfigProblem } from "../domain/threadConfigChecks.js";
import { checkThreadConfigs } from "./schema.js";

// The one reader of thread configs as text: Import's paste, a backup page revision and the config page's last
// revision are all YAML documents, one thread config each.

const ALIASES_REFUSED = "Anchors and aliases (& and *) are not allowed.";

/** A problem in thread configs as text: invalid YAML, or a problem in the thread configs it defines. */
export type ConfigPageProblem = ConfigProblem | Readonly<{ kind: "invalidYaml"; errors: readonly string[] }>;

/** Thread configs read from text: the thread configs, or the first problem in them. */
export type ThreadConfigsRead =
    | Readonly<{ kind: "invalid"; problem: ConfigPageProblem }>
    | Readonly<{ kind: "valid"; configs: readonly ThreadConfig[] }>;

/** What the reader takes from a parsed YAML document. */
interface YamlDocument {
    readonly errors: readonly Readonly<{ message: string }>[];
    readonly toJSON: () => unknown;
}

/** The YAML documents in `text`, and whether any holds an anchor or an alias. */
interface ParsedText {
    readonly documents: readonly YamlDocument[];
    /** An alias could expand a short text into a huge one, so the reader refuses them, and the anchors they name. */
    readonly hasAnchorsOrAliases: boolean;
}

/** Parses `text`'s YAML documents, looking for anchors and aliases before any document's value is built. */
function parseDocuments(text: string): ParsedText {
    const parsed = parseAllDocuments(text);
    const seen = { anchorOrAlias: false };
    for (const document of parsed) {
        visit(document, (_key: unknown, node: unknown): symbol | undefined => {
            if (isAlias(node) || (isNode(node) && node.anchor !== undefined)) {
                seen.anchorOrAlias = true;
                return visit.BREAK;
            }

            return undefined;
        });
    }

    return { documents: parsed, hasAnchorsOrAliases: seen.anchorOrAlias };
}

/** The documents' values, or the errors that kept documents from producing one. */
function documentValues(
    documents: readonly YamlDocument[],
): Readonly<{ errors: string[] }> | Readonly<{ values: unknown[] }> {
    const errors: string[] = [];
    const values: unknown[] = [];
    for (const [index, document] of documents.entries()) {
        try {
            values.push(document.toJSON());
        } catch (error: unknown) {
            if (!(error instanceof Error)) {
                throw error;
            }

            errors.push(`Document ${String(index + 1)}: ${error.message}`);
        }
    }

    return errors.length > 0 ? { errors } : { values };
}

/** The text's YAML documents as values, or the errors in parsing them; anchors and aliases are refused. */
function parseThreadConfigsText(text: string): Readonly<{ errors: string[] }> | Readonly<{ values: unknown[] }> {
    const { documents, hasAnchorsOrAliases } = parseDocuments(text);
    const parseErrors = documents.flatMap((document: YamlDocument, index: number): string[] =>
        document.errors.map(
            (error: Readonly<{ message: string }>): string => `Document ${String(index + 1)}: ${error.message}`,
        ),
    );
    if (parseErrors.length > 0) {
        return { errors: parseErrors };
    }

    return hasAnchorsOrAliases ? { errors: [ALIASES_REFUSED] } : documentValues(documents);
}

/** Parses thread configs written as YAML documents, one each, and checks them. */
export function readThreadConfigsText(text: string): ThreadConfigsRead {
    const parsed = parseThreadConfigsText(text);
    if ("errors" in parsed) {
        return { kind: "invalid", problem: { kind: "invalidYaml", errors: parsed.errors } };
    }

    // Empty documents parse to null; compact drops them before checking.
    return checkThreadConfigs(compact(parsed.values));
}
