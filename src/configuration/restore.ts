import { changeThreadConfigs } from "./changePath.js";
import type { ChangeOutcome, ChangePathPorts } from "./changePath.js";
import { describeListProblem } from "./configProblemWording.js";
import { BACKUP_PAGE } from "./domain/backupFormat.js";
import type { ThreadConfig } from "./domain/threadConfig.js";
import { readThreadConfigsText } from "./domain/threadConfigsText.js";
import type { ConfigPageProblem } from "./domain/threadConfigsText.js";
import { alertOnce } from "./latchedAlert.js";
import { alertListProblems } from "./listProblemsAlert.js";
import type { ConfigurationPorts, PageRevision } from "./ports.js";
import { checkRunningCount } from "./runningCount.js";

// Restore after a reinstall: the backup page's latest revision, stored again when no thread configs are.

export type RestorePorts = ChangePathPorts & Pick<ConfigurationPorts, "backupPage" | "restoreFailureAlert">;
export type RestoreOutcome = "failed" | "none" | "restored" | "stored";

/** The revision and who wrote it, for the logs: a moderator may have edited the backup page by hand. */
function describeRevision(page: PageRevision): string {
    return `backup page revision ${page.revisionId}, last written by ${page.authorName === undefined ? "an unknown author" : `u/${page.authorName}`}`;
}

function describeProblem(problem: ConfigPageProblem): string {
    return problem.kind === "invalidYaml" ? problem.errors.join(" ") : describeListProblem({ kind: "config", problem });
}

/** Stores nothing, logs why, and alerts moderators once, pointing them to Import. */
async function failRestore(page: PageRevision, problem: string, ports: RestorePorts): Promise<"failed"> {
    console.error(`Could not restore ${describeRevision(page)}: ${problem}`);
    await alertOnce(
        { latch: ports.restoreFailureAlert, notifyModerators: ports.notifyModerators },
        {
            subject: "Sticky Manager could not restore its thread configs",
            bodyMarkdown: [
                `The backup page ${BACKUP_PAGE} could not be restored: ${problem}`,
                "Sticky Manager starts with no thread configs. In the subreddit's mod menu, open Sticky Manager threads and use Import to bring them in, from an earlier backup revision, say.",
            ].join("\n\n"),
        },
        "that the backup page could not be restored",
    );
    return "failed";
}

/** What the change path's answer to a restore means. */
async function settle(
    outcome: ChangeOutcome,
    restored: Readonly<{ page: PageRevision; configs: readonly ThreadConfig[] }>,
    ports: RestorePorts,
): Promise<RestoreOutcome> {
    switch (outcome.kind) {
        case "saved":
            console.log(
                `Restored ${String(restored.configs.length)} thread configs from ${describeRevision(restored.page)}.`,
            );
            await alertListProblems(outcome.warnings, ports);
            await checkRunningCount(ports);
            return "restored";
        case "unchanged":
            console.log(`The backup page holds no thread configs, so Sticky Manager starts with none.`);
            return "none";
        case "refused":
            return await failRestore(restored.page, outcome.problems.map(describeListProblem).join(" "), ports);
        case "busy":
        case "conflict":
        case "repeated":
        case "stale":
        case "unreadable":
            console.log("Thread configs were stored meanwhile, so nothing is restored from the backup page.");
            return "stored";
    }
}

/** Restores the thread configs `page` holds, through the change path, expecting no list. */
async function restorePage(page: PageRevision, ports: RestorePorts): Promise<RestoreOutcome> {
    const read = readThreadConfigsText(page.content);
    if (read.kind === "invalid") {
        return await failRestore(page, describeProblem(read.problem), ports);
    }

    const outcome = await changeThreadConfigs(
        {
            change: { kind: "replace", configs: read.configs, source: "restore", revisionId: page.revisionId },
            expected: { kind: "absent" },
            moderator: undefined,
            dropOwnText: false,
        },
        ports,
    );
    return await settle(outcome, { page, configs: read.configs }, ports);
}

/**
 * At install: when no thread configs are stored (a reinstall wiped them) and the backup page holds some, they are
 * stored again through the change path, expecting no list, so a repeated install event finds them stored and does
 * nothing. Each running thread then publishes a new live post, as after any reinstall.
 */
export async function restoreFromBackup(ports: RestorePorts): Promise<RestoreOutcome> {
    if ((await ports.threadConfigStore.read()).list.kind !== "absent") {
        console.log("Thread configs are stored, so nothing is restored from the backup page.");
        return "stored";
    }

    const page = await ports.backupPage.read();
    if (page === undefined) {
        console.log(`There is no backup page ${BACKUP_PAGE}, so Sticky Manager starts with no thread configs.`);
        return "none";
    }

    return await restorePage(page, ports);
}
