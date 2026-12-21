import { describe, expect, it } from "vitest";
import type { FieldView } from "../../../tests/support/formFields.js";
import type { ReadableThreadStatus } from "../../rotation/index.js";
import { layOutStatus } from "./statusForm.js";

// A paused thread, and a live post's own text, in the status form.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = new Date("2026-11-15T10:00:00Z");

const PAUSED: ReadableThreadStatus = {
    kind: "readable",
    configName: "wc-01",
    lifecycle: "paused",
    sunset: false,
    oneOff: false,
    hasDueTime: false,
    pin: { kind: "slot", slot: 3 },
    livePost: {
        kind: "readable",
        id: "t3_wc",
        title: "World Cup",
        slot: 3,
        createdAt: new Date("2026-11-14T10:00:00Z"),
        comments: 12,
        commentCap: 100,
    },
    ownText: { configName: "wc-01", moderator: "mod_user", at: new Date("2026-11-15T09:00:00Z") },
    refreshStatus: {
        lastRefresh: undefined,
        lastSuccessAt: undefined,
        nextRefreshAt: undefined,
        nextRefreshReason: undefined,
    },
    handover: undefined,
    attention: [],
};

describe("a paused thread in the status form", (): void => {
    it("is named as paused, with its live post kept as it is and its own text", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const form = layOutStatus({
            changes: [],
            now: NOW,
            threadConfigs: {
                list: { kind: "readable", configs: [] },
                problems: [],
                backup: { kind: "current", savedAt: undefined },
            },
            threads: { threads: [PAUSED], hourlyCheck: { scheduled: true, runs: undefined } },
            notice: undefined,
        });

        const fields: readonly FieldView[] = form.fields;

        expect(fields.find((field: FieldView): boolean => field.type === "group")).toStrictEqual({
            type: "group",
            label: "wc-01: paused",
            fields: [
                {
                    type: "paragraph",
                    name: "thread-1-live-post",
                    label: "Live post",
                    defaultValue:
                        "World Cup (t3_wc), pinned in slot 3, posted 2026-11-14 10:00 UTC (1 day ago) (paused: it stays as it is until the thread resumes)",
                    lineHeight: 1,
                    disabled: true,
                },
                {
                    type: "paragraph",
                    name: "thread-1-comments",
                    label: "Comments",
                    defaultValue: "12 of 100",
                    lineHeight: 1,
                    disabled: true,
                },
                {
                    type: "paragraph",
                    name: "thread-1-own-text",
                    label: "Own text",
                    defaultValue:
                        "Set by u/mod_user 2026-11-15 09:00 UTC (1 hour ago); refreshes keep it until the post rotates.",
                    lineHeight: 1,
                    disabled: true,
                },
                {
                    type: "paragraph",
                    name: "thread-1-next-refresh",
                    label: "Next refresh",
                    defaultValue: "None: it is paused",
                    lineHeight: 1,
                    disabled: true,
                },
                {
                    type: "paragraph",
                    name: "thread-1-last-refresh",
                    label: "Last refresh",
                    defaultValue: "None yet",
                    lineHeight: 1,
                    disabled: true,
                },
            ],
        });
    });
});
