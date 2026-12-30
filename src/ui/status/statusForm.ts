import type { Form, FormField } from "@devvit/web/shared";
import type { Change } from "../../changes/views.js";
import type { ThreadConfigsStatus } from "../../configuration/views.js";
import { needsAttention } from "../../rotation/views.js";
import type { ReadableThreadStatus, ThreadStatus, ThreadStatuses } from "../../rotation/views.js";
import { formatMonthly, formatUtc } from "../shared/displayText.js";
import { STATUS_PROMPTS } from "../shared/fieldPrompts.js";
import { shownText } from "../shared/shownText.js";
import { describeChanges } from "./changeText.js";
import { describeHourlyCheck, describeSummary, describeThreadConfigs, UNREADABLE_SUMMARY } from "./statusText.js";
import {
    describeAttention,
    describeComments,
    describeHandover,
    describeLastRefresh,
    describeLastSuccess,
    describeNextRefresh,
    describeOwnTextSet,
    describeThreadLivePost,
} from "./threadStatusText.js";

// The status form: read-only fields, and one select for opening a live post. Field names come from each group's
// position, never from a thread config's name, which may be any string.

/** The status form's name, as devvit.json declares it. */
export const STATUS_FORM_NAME = "statusForm";
/** The status form's only field a moderator fills in: the thread config whose live post to open. */
export const STATUS_FORM_CHOICE = "threadConfig";

/** What the status shows, as of `now`. */
export interface StatusView {
    readonly now: Date;
    /** The stored thread configs, the problems they hold, and the backup page. */
    readonly threadConfigs: ThreadConfigsStatus;
    /** Undefined when the stored thread configs cannot be read. */
    readonly threads: ThreadStatuses | undefined;
    /** A line the description opens with, such as why a live post did not open. */
    readonly notice: string | undefined;
    /** The latest changes, newest first; "unreadable" when the change history could not be read. */
    readonly changes: readonly Change[] | "unreadable";
}

function readableFields(status: ReadableThreadStatus, prefix: string, now: Date): FormField[] {
    const { livePost, refreshStatus, handover, attention } = status;
    return [
        shownText(`${prefix}-live-post`, "Live post", describeThreadLivePost(status, now)),
        ...(livePost.kind === "none" ? [] : [shownText(`${prefix}-comments`, "Comments", describeComments(livePost))]),
        ...(status.ownText === undefined
            ? []
            : [shownText(`${prefix}-own-text`, "Own text", describeOwnTextSet(status.ownText, now))]),
        ...(status.monthlySchedule === undefined
            ? []
            : [
                  shownText(
                      `${prefix}-schedule`,
                      "Schedule",
                      formatMonthly(status.monthlySchedule.rule, status.monthlySchedule.time),
                  ),
              ]),
        shownText(`${prefix}-next-refresh`, "Next refresh", describeNextRefresh(status, now)),
        shownText(`${prefix}-last-refresh`, "Last refresh", describeLastRefresh(refreshStatus.lastRefresh, now)),
        ...(refreshStatus.lastRefresh?.outcome === "failed"
            ? [
                  shownText(
                      `${prefix}-last-success`,
                      "Last success",
                      describeLastSuccess(refreshStatus.lastSuccessAt, now),
                  ),
              ]
            : []),
        ...(handover === undefined ? [] : [shownText(`${prefix}-handover`, "Handover", describeHandover(handover))]),
        ...(attention.length === 0
            ? []
            : [shownText(`${prefix}-attention`, "Needs attention", attention.map(describeAttention).join("\n"))]),
    ];
}

/** A thread's group's label: its name, and whether it needs attention, is paused or has ended. */
function describeGroup(status: ThreadStatus): string {
    if (needsAttention(status)) {
        return `${status.configName}: needs attention`;
    }

    return status.kind === "readable" && status.lifecycle !== "running"
        ? `${status.configName}: ${status.lifecycle}`
        : status.configName;
}

function threadGroup(status: ThreadStatus, index: number, now: Date): FormField {
    const prefix = `thread-${String(index + 1)}`;
    return {
        type: "group",
        label: describeGroup(status),
        fields:
            status.kind === "unreadable"
                ? [shownText(`${prefix}-status`, "Status", "Could not read its status.")]
                : readableFields(status, prefix, now),
    };
}

/** The select of thread configs whose live post can be opened; none when no live post can be. */
function livePostChoice(threads: readonly ThreadStatus[]): FormField[] {
    const options = threads.flatMap((status: ThreadStatus): { label: string; value: string }[] =>
        status.kind === "readable" && status.livePost.kind === "readable"
            ? [{ label: `${status.configName}: ${status.livePost.title}`, value: status.configName }]
            : [],
    );
    return options.length === 0
        ? []
        : [
              {
                  type: "select",
                  name: STATUS_FORM_CHOICE,
                  label: "Open a live post",
                  helpText: STATUS_PROMPTS.livePost,
                  options,
                  required: false,
              },
          ];
}

/** Each managed thread, then the choice: last, so it sits above the form's buttons. */
function threadFields(threads: ThreadStatuses, now: Date): FormField[] {
    return [
        ...threads.threads.map((status: ThreadStatus, index: number): FormField => threadGroup(status, index, now)),
        ...livePostChoice(threads.threads),
    ];
}

/**
 * The status form: the summary, the hourly refresh check and the thread configs, then each managed thread, those needing
 * attention first and the paused ones last, then the choice of a live post to open, directly above the Open button.
 */
export function layOutStatus(view: StatusView): Form {
    const { threads, now, notice } = view;
    const asOf = `As of ${formatUtc(now)}.`;
    return {
        title: "Sticky Manager status",
        description: notice === undefined ? asOf : `${notice} ${asOf}`,
        fields: [
            shownText("summary", "Summary", threads === undefined ? UNREADABLE_SUMMARY : describeSummary(threads)),
            ...(threads === undefined
                ? []
                : [shownText("refresh-check", "Hourly refresh check", describeHourlyCheck(threads.hourlyCheck, now))]),
            shownText("thread-configs", "Thread configs", describeThreadConfigs(view.threadConfigs, now)),
            shownText("changes", "Latest changes", describeChanges(view.changes)),
            ...(threads === undefined ? [] : threadFields(threads, now)),
        ],
        acceptLabel: "Open",
        cancelLabel: "Close",
    };
}
