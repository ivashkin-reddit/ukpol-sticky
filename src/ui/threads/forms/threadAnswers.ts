import type { UiResponse } from "@devvit/web/shared";
import { describeListProblem } from "../../../configuration/views.js";
import type { ChangeOutcome, ThreadConfig } from "../../../configuration/views.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import type { ProblemPlaces } from "../fields/threadFields.js";
import {
    BUSY_TOAST,
    deletedNotice,
    describeConflict,
    describeMergedConflict,
    UNREADABLE_NOTICE,
} from "../fields/threadText.js";
import type { ThreadReads } from "./threadAccess.js";
import { conflictHelp, placeProblems } from "./threadHelp.js";
import { showThreads } from "./threadViews.js";

// What a threads form answers when its change was not saved: the form again, over the thread as it stands now, with
// each problem or another moderator's change beside its field; the threads form when the thread or the list is gone;
// or a toast when Sticky Manager is busy. Each is logged, naming the moderator and the thread config. After a conflict,
// a form that can be merged shows the other change, keeping the moderator's own (threadMerge.ts).

/** A change that was not saved. */
export type Unsaved = Exclude<ChangeOutcome, Readonly<{ kind: "repeated" | "saved" | "unchanged" }>>;

/** A conflict supplies the exact version compared. A refusal keeps the original form's version. */
type ShowAgain = (help: FieldHelp, notice: string | undefined, compared?: ThreadConfig) => Promise<UiResponse>;

/** A form shown again merged over the thread as it stands now. */
export interface MergedReshow {
    /** The fields both moderators changed, which keep the moderator's value. */
    readonly clashing: readonly string[];
    /** The form again, with the merged values, `help` beside its fields, and `notice`. */
    readonly again: ShowAgain;
}

/** How the form a change came from is shown again, and how the logs name the change. */
export interface Reshow {
    readonly moderator: string;
    readonly configName: string;
    /** The change as the logs name it, such as "change to the settings". */
    readonly what: string;
    /** Where the form shows each problem. */
    readonly places: ProblemPlaces;
    /** The fields the form shows another moderator's change beside. */
    readonly shown: readonly string[];
    /** The form again, with the moderator's values, `help` beside its fields, and `notice`. */
    readonly again: ShowAgain;
    /**
     * After a conflict, the form merged over `current`, the thread as it stands now; undefined when it cannot be merged
     * (a form with no fields to merge, or one that carried no fields' fingerprints), which shows the moderator's values.
     */
    readonly merge: (current: ThreadConfig) => MergedReshow | undefined;
}

function describeSubject(reshow: Reshow): string {
    return `u/${reshow.moderator}'s ${reshow.what} of thread config ${reshow.configName}`;
}

async function answerConflict(
    outcome: Extract<Unsaved, Readonly<{ kind: "conflict" }>>,
    reshow: Reshow,
    context: ThreadReads,
): Promise<UiResponse> {
    if (outcome.current === undefined) {
        console.warn(`${describeSubject(reshow)} was not saved: the thread config was deleted since its form opened.`);
        return await showThreads(context, deletedNotice(reshow.configName));
    }

    const { lastChange } = outcome;
    const merged = reshow.merge(outcome.current);
    if (merged === undefined) {
        console.warn(`${describeSubject(reshow)} met a change made since its form opened; showed the form again.`);
        return await reshow.again(
            conflictHelp(lastChange, reshow.shown),
            describeConflict(lastChange),
            outcome.current,
        );
    }

    console.warn(
        `${describeSubject(reshow)} met a change made since its form opened; showed the form again, merged (${String(merged.clashing.length)} fields both changed).`,
    );
    return await merged.again(
        conflictHelp(lastChange, reshow.shown, merged.clashing),
        describeMergedConflict(lastChange),
        outcome.current,
    );
}

async function answerRefused(
    problems: Extract<Unsaved, Readonly<{ kind: "refused" }>>["problems"],
    reshow: Reshow,
): Promise<UiResponse> {
    console.warn(`Refused ${describeSubject(reshow)}: ${problems.map(describeListProblem).join(" ")}`);
    const placed = placeProblems(problems, reshow.places);
    return await reshow.again(placed.help, placed.notice);
}

/** The answer to a change that was not saved, after its log line. */
export async function answerUnsaved(outcome: Unsaved, reshow: Reshow, context: ThreadReads): Promise<UiResponse> {
    switch (outcome.kind) {
        case "conflict":
            return await answerConflict(outcome, reshow, context);
        case "stale":
            console.warn(`${describeSubject(reshow)} met a change made since its form opened; showed the form again.`);
            return await reshow.again({}, describeConflict(undefined));
        case "refused":
            return await answerRefused(outcome.problems, reshow);
        case "unreadable":
            console.warn(`${describeSubject(reshow)} was not saved: the stored thread configs cannot be read.`);
            return await showThreads(context, UNREADABLE_NOTICE);
        case "busy":
            console.log(`${describeSubject(reshow)} found Sticky Manager busy with other changes; asked to try again.`);
            return { showToast: BUSY_TOAST };
    }
}
