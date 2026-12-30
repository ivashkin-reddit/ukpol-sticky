// Only direct, reviewed exports may supply executable values to a menu. Check the original name before aliasing.
const VALUES = new Map([
    ["changes/domain/changeRules.js", ["describeEndingReason", "describeReplaceGroups", "describeThreadAction"]],
    ["configuration/application/backups/backup.js", ["LISTED_REVISIONS"]],
    ["configuration/application/configProblemWording.js", ["describeListProblem", "describeTextProblem"]],
    ["configuration/codecs/backupFormat.js", ["MAX_PASTE_LENGTH"]],
    ["configuration/domain/fingerprint.js", ["fingerprint"]],
    ["configuration/application/evaluate.js", ["listProblems"]],
    ["configuration/domain/listProblems.js", ["MAX_RUNNING"]],
    [
        "configuration/domain/threadConfig.js",
        ["AGE_LIMIT_HOURS", "getPin", "isOneOff", "lifecycleOf", "MAX_SLOT", "ONE_OFF", "SCHEDULE_FREQUENCIES"],
    ],
    ["configuration/domain/threadConfigChecks.js", ["THREAD_LIMITS"]],
    ["configuration/domain/titleTemplate.js", ["renderTitle"]],
    ["configuration/application/fieldNames.js", ["describeFields"]],
    [
        "configuration/domain/lifecycle.js",
        ["lifecycleAfter", "offersPlainDelete", "THREAD_INTENTS", "offeredIntents", "chosenIntent"],
    ],
    ["highlights/domain/labels.js", ["HIGHLIGHT_LABELS", "isHighlightLabel", "labelName"]],
    ["highlights/limits.js", ["MAX_HIGHLIGHTS"]],
    ["highlights/domain/slotRules.js", ["OLD_REDDIT_SLOTS"]],
    ["rotation/application/status/threadStatus.js", ["needsAttention"]],
]);
const STATUS = new Map([
    ["configuration/index.js", ["getPin", "isOneOff", "lifecycleOf", "renderTitle", "renderEndNote", "fingerprint"]],
    ["highlights/index.js", ["MAX_HIGHLIGHTS", "slotOf"]],
]);

// Test the imported name, never the alias. Resolve only the declared paths. Alternate paths cannot broaden access.
/** @type {Map<string,string[]>} */
const views = new Map();
for (const [target, names] of VALUES) {
    const source = target.slice(target.indexOf("/") + 1);
    const capability = target.slice(0, target.indexOf("/"));
    const rules = views.get(capability) ?? [];
    views.set(capability, rules);
    rules.push(
        `ExportNamedDeclaration[source.value='./${source}'] > ExportSpecifier[local.name=/^(${names.join("|")})$/]`,
    );
}
const status = [];
for (const [target, names] of STATUS) {
    const source = `../../../${target}`;
    const values = names.join("|");
    status.push(
        `ImportDeclaration[source.value='${source}'] > ImportSpecifier[imported.name=/^(${values})$/]`,
        `ExportNamedDeclaration[source.value='${source}'] > ExportSpecifier[local.name=/^(${values})$/]`,
    );
}
const message = "Use direct, approved names or types only. Bind commands in composition.";
const outside =
    ":matches(ImportDeclaration,ExportNamedDeclaration,ExportAllDeclaration,ImportExpression)[source.value=/(configuration|highlights)/][importKind!='type'][exportKind!='type']";
const viewSyntax = {
    selector:
        "ExportAllDeclaration[exportKind!='type'], ExportDefaultDeclaration, ImportExpression, ImportDeclaration[importKind!='type'], ExportNamedDeclaration[exportKind!='type'][declaration.type]",
    message,
};
const namedValue = "ExportNamedDeclaration[exportKind!='type'] > ExportSpecifier[exportKind!='type']";
export const readBoundaries = [{ files: ["src/*/views.ts"], checks: [viewSyntax, { selector: namedValue, message }] }];
for (const [capability, selectors] of views) {
    const selector = `${namedValue}:not(:matches(${selectors.join(",")}))`;
    readBoundaries.push({ files: [`src/${capability}/views.ts`], checks: [viewSyntax, { selector, message }] });
}
readBoundaries.push({
    files: ["src/rotation/application/status/*.ts"],
    checks: [
        {
            selector: `${outside}:matches(ExportAllDeclaration,ImportExpression), ${outside} > :matches(ImportNamespaceSpecifier,ImportDefaultSpecifier)`,
            message,
        },
        {
            selector: `${outside} > :matches(ImportSpecifier,ExportSpecifier)[importKind!='type'][exportKind!='type']:not(:matches(${status.join(",")}))`,
            message,
        },
    ],
});
