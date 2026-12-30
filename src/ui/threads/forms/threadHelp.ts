import { uniq } from "lodash";
import type { Change, FieldChange } from "../../../changes/views.js";
import { describeListProblem } from "../../../configuration/views.js";
import type { ListProblem } from "../../../configuration/views.js";
import { formatUtc } from "../../shared/displayText.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { THREAD_FIELDS } from "../fields/threadFields.js";
import type { ProblemPlaces } from "../fields/threadFields.js";
import { problemField } from "./problemField.js";

// What a threads form shown again says beside its fields: each problem that refused the change, and each field another
// moderator changed since the form was opened. What belongs beside no field the form shows joins its notice.

/** Settings whose values read plainly in a sentence; the pin and the lock are named without theirs. */
const VALUES_SHOWN: readonly string[] = [
    THREAD_FIELDS.title,
    THREAD_FIELDS.frequency,
    THREAD_FIELDS.postTime,
    THREAD_FIELDS.maxComments,
    THREAD_FIELDS.body,
    THREAD_FIELDS.endNote,
];

type Placed = Readonly<{ field: string | undefined; text: string }>;

/** The help beside each field, and the notice; the notice undefined when everything has a field. */
export type Placement = Readonly<{ help: FieldHelp; notice: string | undefined }>;

function placeOne(problem: ListProblem, places: ProblemPlaces): Placed {
    const field = problemField(problem);
    return { field: field === undefined ? undefined : places[field], text: describeListProblem(problem) };
}

/** Each problem's text beside the field the form shows it at, joined when several share one; the rest in the notice. */
export function placeProblems(problems: readonly ListProblem[], places: ProblemPlaces): Placement {
    const placed = problems.map((problem: ListProblem): Placed => placeOne(problem, places));
    const fields = uniq(placed.flatMap(({ field }: Placed): string[] => (field === undefined ? [] : [field])));
    const textsAt = (field: string | undefined): string =>
        placed
            .filter((candidate: Placed): boolean => candidate.field === field)
            .map(({ text }: Placed): string => text)
            .join(" ");
    const loose = textsAt(undefined);
    return {
        help: Object.fromEntries(fields.map((field: string): [string, string] => [field, textsAt(field)])),
        notice: loose === "" ? undefined : loose,
    };
}

/** The form field a thread config field shows in: a slot and sticky both show as the pin. */
function formFieldOf(field: string): string {
    return field === "slot" || field === "sticky" ? THREAD_FIELDS.pin : field;
}

/** What a field both moderators changed says after who changed it: the moderator's own value stays. */
const YOURS_KEPT = "Yours is kept; save to apply it, or change it.";
/** Who changed a clashing field, when the last change to the thread does not name it. */
const CHANGED_SINCE = "Another moderator changed this since you opened the form.";

/** Beside each field among `shown` that the last change to the thread touched: who changed it, when, and to what. */
function lastChangeHelp(lastChange: Change | undefined, shown: readonly string[]): FieldHelp {
    if (lastChange?.kind !== "thread") {
        return {};
    }

    const who = `${lastChange.moderator === undefined ? "Sticky Manager" : `u/${lastChange.moderator}`} changed this at ${formatUtc(lastChange.at)}`;
    return Object.fromEntries(
        lastChange.fields
            .map((change: FieldChange): readonly [string, FieldChange] => [formFieldOf(change.field), change])
            .filter(([field]: readonly [string, FieldChange]): boolean => shown.includes(field))
            .map(([field, change]: readonly [string, FieldChange]): [string, string] => [
                field,
                VALUES_SHOWN.includes(field) && change.after !== undefined
                    ? `${who}; it is now ${change.after}.`
                    : `${who}.`,
            ]),
    );
}

/**
 * Beside each field among `shown` that the last change to the thread touched: who changed it, when, and to what; and
 * beside each field in `clashing`, which both moderators changed, that the moderator's own value is kept.
 */
export function conflictHelp(
    lastChange: Change | undefined,
    shown: readonly string[],
    clashing: readonly string[] = [],
): FieldHelp {
    const help = lastChangeHelp(lastChange, shown);
    return {
        ...help,
        ...Object.fromEntries(
            clashing.map((field: string): [string, string] => [field, `${help[field] ?? CHANGED_SINCE} ${YOURS_KEPT}`]),
        ),
    };
}
