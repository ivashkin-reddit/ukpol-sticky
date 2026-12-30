import { isAlias, isMap, isNode, isScalar, parseAllDocuments, visit } from "yaml";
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
    readonly root: "empty" | "mapping" | "other";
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
    const documents: YamlDocument[] = [];
    const seen = { anchorOrAlias: false };
    for (const document of parseAllDocuments(text)) {
        visit(document, (_key: unknown, node: unknown): symbol | undefined => {
            if (isAlias(node) || (isNode(node) && node.anchor !== undefined)) {
                seen.anchorOrAlias = true;
                return visit.BREAK;
            }

            return undefined;
        });

        // Empty documents and explicit nulls both decode to null. Only a bare separator has no value token.
        const { contents } = document;
        const empty =
            contents === null ||
            (isScalar(contents) && contents.type === "PLAIN" && contents.source === "" && contents.tag === undefined);
        const nonEmptyRoot = isMap(contents) ? "mapping" : "other";
        documents.push({
            root: empty ? "empty" : nonEmptyRoot,
            errors: document.errors,
            toJSON: (): unknown => document.toJSON(),
        });
    }

    return { documents, hasAnchorsOrAliases: seen.anchorOrAlias };
}

function invalidYaml(errors: readonly string[]): ThreadConfigsRead {
    return { kind: "invalid", problem: { kind: "invalidYaml", errors } };
}

/** Convert each non-empty document and validate the whole list. */
function readDocuments(documents: readonly YamlDocument[]): ThreadConfigsRead {
    const errors: string[] = [];
    const values: unknown[] = [];
    for (const [index, document] of documents.entries()) {
        try {
            if (document.root !== "empty") {
                values.push(document.toJSON());
            }
        } catch (error: unknown) {
            if (!(error instanceof Error)) {
                throw error;
            }

            errors.push(`Document ${String(index + 1)}: ${error.message}`);
        }
    }

    return errors.length > 0 ? invalidYaml(errors) : checkThreadConfigs(values);
}

/** Parses thread configs written as YAML documents, one each, and checks them. */
export function readThreadConfigsText(text: string): ThreadConfigsRead {
    const { documents, hasAnchorsOrAliases } = parseDocuments(text);
    const parseErrors = documents.flatMap((document: YamlDocument, index: number): string[] =>
        document.errors.map(
            (error: Readonly<{ message: string }>): string => `Document ${String(index + 1)}: ${error.message}`,
        ),
    );
    if (parseErrors.length > 0) {
        return invalidYaml(parseErrors);
    }

    if (hasAnchorsOrAliases) {
        return invalidYaml([ALIASES_REFUSED]);
    }
    const invalid = documents.findIndex((document: YamlDocument): boolean => document.root === "other");
    if (invalid !== -1) {
        return {
            kind: "invalid",
            problem: {
                kind: "invalidSchema",
                errors: `Document ${String(invalid + 1)} must contain one thread config with named fields`,
            },
        };
    }

    return readDocuments(documents);
}
