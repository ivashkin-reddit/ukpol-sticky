import type { Form, FormField } from "@devvit/web/shared";
import { describe, expect, it } from "vitest";
import type { ThreadConfigsStatus } from "./configuration/index.js";
import type { ReadableThreadStatus } from "./rotation/index.js";
import { layOutStatus } from "./statusForm.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-04-21T10:00:00Z");

const THREAD_CONFIGS: ThreadConfigsStatus = {
    list: { kind: "readable", configs: [] },
    problems: [],
    backup: { kind: "current", savedAt: undefined },
};

const HEALTHY: ReadableThreadStatus = {
    kind: "readable",
    configName: "daily-thread",
    lifecycle: "running",
    sunset: false,
    oneOff: false,
    hasDueTime: true,
    pin: { kind: "slot", slot: 1 },
    livePost: {
        kind: "readable",
        id: "t3_daily",
        title: "Daily thread",
        slot: 1,
        createdAt: new Date("2026-04-21T05:00:00Z"),
        comments: 12,
        commentCap: 100,
    },
    ownText: undefined,
    refreshStatus: {
        lastRefresh: { at: new Date("2026-04-21T05:00:00Z"), outcome: "succeeded" },
        lastSuccessAt: new Date("2026-04-21T05:00:00Z"),
        nextRefreshAt: new Date("2026-04-21T12:30:05Z"),
        nextRefreshReason: "to rotate it",
    },
    handover: undefined,
    attention: [],
};

const FAILING: ReadableThreadStatus = {
    kind: "readable",
    configName: "loose-thread",
    lifecycle: "running",
    sunset: false,
    oneOff: false,
    hasDueTime: false,
    pin: { kind: "none" },
    livePost: { kind: "unreadable", postId: "t3_loose" },
    ownText: undefined,
    refreshStatus: {
        lastRefresh: { at: new Date("2026-04-21T09:50:00Z"), outcome: "failed", failure: "Reddit is down" },
        lastSuccessAt: undefined,
        nextRefreshAt: new Date("2026-04-21T10:05:05Z"),
        nextRefreshReason: "to retry it after a failure",
    },
    handover: { newPostId: "t3_new", oldPostId: "t3_loose" },
    attention: [{ kind: "failed" }, { kind: "postUnreadable" }],
};

function shown(name: string, label: string, defaultValue: string): FormField {
    return { type: "string", name, label, defaultValue, disabled: true };
}

function shownParagraph(name: string, label: string, defaultValue: string): FormField {
    return { type: "paragraph", name, label, defaultValue, disabled: true };
}

/** A form field as these checks read it: Devvit's field types have mutable arrays, which this view keeps read-only. */
type FieldView = Readonly<{ name?: string; defaultValue?: unknown; fields?: readonly FieldView[] }>;

/** Every field's name, groups' fields included, in order. */
function namesOf(fields: readonly FieldView[]): readonly string[] {
    return fields.flatMap((field: FieldView): readonly string[] => {
        if (field.fields !== undefined) {
            return namesOf(field.fields);
        }

        return field.name === undefined ? [] : [field.name];
    });
}

/** The text a field named `name` shows, wherever it is in the form. */
function textOf(fields: readonly FieldView[], name: string): unknown {
    return fields
        .flatMap((field: FieldView): readonly FieldView[] => field.fields ?? [field])
        .find((field: FieldView): boolean => field.name === name)?.defaultValue;
}

describe(layOutStatus, (): void => {
    it(
        "lays out the summary, the refresh check, the thread configs, each thread, then the choice",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            const expected: Form = {
                title: "Sticky Manager status",
                description: "As of 2026-04-21 10:00 UTC.",
                acceptLabel: "Open",
                cancelLabel: "Close",
                fields: [
                    shown("summary", "Summary", "2 managed threads: 1 running, 1 needs attention."),
                    shown("refresh-check", "Hourly refresh check", "No run recorded yet."),
                    shownParagraph("thread-configs", "Thread configs", "0 of 10 running.\nBackup page: up to date."),
                    shownParagraph("changes", "Latest changes", "No changes yet."),
                    {
                        type: "group",
                        label: "loose-thread: needs attention",
                        fields: [
                            shown("thread-1-live-post", "Live post", "Could not read t3_loose from Reddit."),
                            shown("thread-1-comments", "Comments", "Unknown"),
                            shown(
                                "thread-1-next-refresh",
                                "Next refresh",
                                "2026-04-21 10:05 UTC (in 5 minutes), to retry it after a failure",
                            ),
                            shownParagraph(
                                "thread-1-last-refresh",
                                "Last refresh",
                                "Failed 2026-04-21 09:50 UTC (10 minutes ago): Reddit is down",
                            ),
                            shown("thread-1-last-success", "Last success", "Never"),
                            shown(
                                "thread-1-handover",
                                "Handover",
                                "Unfinished: new post t3_new is published; the next refresh finishes the handover.",
                            ),
                            shownParagraph(
                                "thread-1-attention",
                                "Needs attention",
                                "Its last refresh failed; it is retried within 15 minutes.\nIts live post could not be read from Reddit.",
                            ),
                        ],
                    },
                    {
                        type: "group",
                        label: "daily-thread",
                        fields: [
                            shown(
                                "thread-2-live-post",
                                "Live post",
                                "Daily thread (t3_daily), pinned in slot 1 (old.reddit sticky), posted 2026-04-21 05:00 UTC (5 hours ago)",
                            ),
                            shown("thread-2-comments", "Comments", "12 of 100"),
                            shown(
                                "thread-2-next-refresh",
                                "Next refresh",
                                "2026-04-21 12:30 UTC (in 3 hours), to rotate it",
                            ),
                            shownParagraph(
                                "thread-2-last-refresh",
                                "Last refresh",
                                "Succeeded 2026-04-21 05:00 UTC (5 hours ago)",
                            ),
                        ],
                    },
                    // Last, so the choice sits directly above the form's Open button.
                    {
                        type: "select",
                        name: "threadConfig",
                        label: "Open a live post",
                        helpText: "Leave this empty to reload the status.",
                        options: [{ label: "daily-thread: Daily thread", value: "daily-thread" }],
                        required: false,
                    },
                ],
            };

            expect(
                layOutStatus({
                    changes: [],
                    now: NOW,
                    threadConfigs: THREAD_CONFIGS,
                    threads: {
                        threads: [FAILING, HEALTHY],
                        hourlyCheck: { scheduled: true, runs: undefined },
                    },
                    notice: undefined,
                }),
            ).toStrictEqual(expected);
        },
    );

    it(
        "shows only the summary and the thread configs when the stored thread configs cannot be read",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            expect(
                layOutStatus({
                    changes: [],
                    now: NOW,
                    threadConfigs: {
                        list: { kind: "unreadable", reason: "not JSON" },
                        problems: [],
                        backup: { kind: "saved", savedAt: undefined },
                    },
                    threads: undefined,
                    notice: undefined,
                }).fields,
            ).toStrictEqual([
                shown("summary", "Summary", "Sticky Manager cannot read its stored thread configs."),
                shownParagraph(
                    "thread-configs",
                    "Thread configs",
                    "The stored thread configs cannot be read, so refreshes have stopped. Open Sticky Manager threads and restore the latest backup with Import.\nBackup page: never written.",
                ),
                shownParagraph("changes", "Latest changes", "No changes yet."),
            ]);
        },
    );

    it(
        "omits the choice when no live post can be opened, and omits Comments with no live post",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            const form = layOutStatus({
                changes: [],
                now: NOW,
                threadConfigs: THREAD_CONFIGS,
                threads: {
                    threads: [{ ...HEALTHY, livePost: { kind: "none" } }],
                    hourlyCheck: { scheduled: true, runs: undefined },
                },
                notice: undefined,
            });

            expect(namesOf(form.fields)).toStrictEqual([
                "summary",
                "refresh-check",
                "thread-configs",
                "changes",
                "thread-1-live-post",
                "thread-1-next-refresh",
                "thread-1-last-refresh",
            ]);
        },
    );

    it("opens the description with a notice, and cuts a long failure to 500 characters", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const longFailure: ReadableThreadStatus = {
            ...FAILING,
            refreshStatus: {
                ...FAILING.refreshStatus,
                lastRefresh: { at: new Date("2026-04-21T09:50:00Z"), outcome: "failed", failure: "x".repeat(600) },
            },
        };
        const form = layOutStatus({
            changes: [],
            now: NOW,
            threadConfigs: THREAD_CONFIGS,
            threads: { threads: [longFailure], hourlyCheck: { scheduled: true, runs: undefined } },
            notice: "The thread config you chose has no live post now.",
        });

        expect(form.description).toBe("The thread config you chose has no live post now. As of 2026-04-21 10:00 UTC.");
        expect(textOf(form.fields, "thread-1-last-refresh")).toBe(
            `Failed 2026-04-21 09:50 UTC (10 minutes ago): ${"x".repeat(499)}…`,
        );
        expect(textOf(form.fields, "thread-configs")).toBe("0 of 10 running.\nBackup page: up to date.");
    });

    it("shows a thread config whose status could not be read", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            layOutStatus({
                changes: [],
                now: NOW,
                threadConfigs: THREAD_CONFIGS,
                threads: {
                    threads: [{ kind: "unreadable", configName: "weekly-thread" }],
                    hourlyCheck: { scheduled: true, runs: undefined },
                },
                notice: undefined,
            }).fields.at(-1),
        ).toStrictEqual({
            type: "group",
            label: "weekly-thread: needs attention",
            fields: [shown("thread-1-status", "Status", "Could not read its status.")],
        });
    });
});
