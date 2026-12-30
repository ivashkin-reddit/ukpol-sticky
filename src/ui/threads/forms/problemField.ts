import type { ListProblem, ThreadField } from "../../../configuration/views.js";

type ConfigProblem = Extract<ListProblem, { kind: "config" }>["problem"];
/** The form field a config problem belongs beside; undefined for one that belongs at the top of the form. */
function configProblemField(problem: ConfigProblem): ThreadField | undefined {
    switch (problem.kind) {
        case "invalidValue":
            return problem.field;
        case "incompleteSchedule":
            return "postTime";
        case "invalidDateFormat":
            return "title";
        case "sharedSlot":
        case "tooManyPinned":
            return "pin";
        case "duplicateNames":
        case "invalidSchema":
            return undefined;
    }
}

/** The form field a problem belongs beside; undefined for one that belongs at the top of the form. */
export function problemField(problem: ListProblem): ThreadField | "then" | undefined {
    switch (problem.kind) {
        case "config":
            return configProblemField(problem.problem);
        case "sharedSlot":
        case "tooManyPinned":
            return "pin";
        case "tooManyRunning":
            return "then";
        case "backupTooLarge":
            return "body";
        case "nameTaken":
            return "name";
        case "pendingWrite":
        case "deleted":
            return undefined;
    }
}
