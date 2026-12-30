import type { ListProblem } from "../../domain/listProblems.js";
import type { ConfigurationPorts } from "../../ports.js";
import { describeListProblem } from "../configProblemWording.js";

/**
 * One alert listing the problems a stored list holds under rules it was not checked against, as after a restore or the
 * upgrade. More than ten running has its own latched alert (checkRunningCount), so it is left out here.
 */
export async function alertListProblems(
    problems: readonly ListProblem[],
    ports: Pick<ConfigurationPorts, "notifyModerators">,
): Promise<void> {
    const others = problems.filter((problem: ListProblem): boolean => problem.kind !== "tooManyRunning");
    if (others.length === 0) {
        return;
    }

    await ports.notifyModerators({
        subject: "Sticky Manager's thread configs break rules it now checks",
        bodyMarkdown: [
            "Sticky Manager stored these thread configs as they were, but they break rules it now checks:",
            ...others.map((problem: ListProblem): string => `* ${describeListProblem(problem)}`),
            "Fix them in the subreddit's mod menu: Sticky Manager threads. Until then, changes that do not involve them still save.",
        ].join("\n\n"),
    });
}
