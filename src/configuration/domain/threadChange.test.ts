import { describe, expect, it } from "vitest";
import { MODERATOR_CONTEXT, PLANNED_AT, settingsOf, thread } from "../../../tests/support/threadChangeFixtures.js";
import type { ListProblem } from "./listProblems.js";
import { planChange } from "./threadChange.js";
import type { ChangePlan, ThreadChange, ThreadSettings } from "./threadChange.js";
import type { ThreadConfig } from "./threadConfig.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** The plan's entry, or undefined when it planned none. */
function entryOf(plan: ChangePlan): unknown {
    return plan.kind === "planned" ? plan.entry : undefined;
}

describe("planChange for one thread", (): void => {
    it(
        "plans an edit: the new list, a changed entry naming the fields, and a refresh of the running thread",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            const before = [thread("a"), thread("b")];
            const plan = planChange(
                before,
                { kind: "edit", configName: "a", settings: { ...settingsOf(thread("a")), title: "New" } },
                MODERATOR_CONTEXT,
            );

            expect(plan).toStrictEqual({
                kind: "planned",
                configs: [thread("a", { title: "New" }), thread("b")],
                entry: {
                    kind: "thread",
                    at: PLANNED_AT,
                    moderator: "mod_user",
                    action: "changed",
                    configName: "a",
                    fields: [{ field: "title", before: "a title", after: "New" }],
                },
                effects: { refresh: ["a"], stop: [], forget: [] },
                warnings: [],
            });
        },
    );

    it("keeps the thread's body and end note through an edit of its settings", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const before = [thread("a", { endNote: "Moved on" })];
        const plan = planChange(
            before,
            { kind: "edit", configName: "a", settings: { ...settingsOf(before[0] ?? thread("a")), maxComments: 9 } },
            MODERATOR_CONTEXT,
        );

        expect(plan.kind === "planned" ? plan.configs : undefined).toStrictEqual([
            thread("a", { endNote: "Moved on", maxComments: 9 }),
        ]);
    });

    it("names pausing as such, and stops the thread's refreshes", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const plan = planChange(
            [thread("a")],
            { kind: "edit", configName: "a", settings: { ...settingsOf(thread("a")), enabled: false } },
            MODERATOR_CONTEXT,
        );

        expect(entryOf(plan)).toStrictEqual({
            kind: "thread",
            at: PLANNED_AT,
            moderator: "mod_user",
            action: "paused",
            configName: "a",
            fields: [],
        });
        expect(plan.kind === "planned" ? plan.effects : undefined).toStrictEqual({
            refresh: [],
            stop: ["a"],
            forget: [],
        });
    });

    it("names resuming as such, and refreshes the thread", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const plan = planChange(
            [thread("a", { enabled: false })],
            { kind: "edit", configName: "a", settings: settingsOf(thread("a")) },
            MODERATOR_CONTEXT,
        );

        expect(entryOf(plan)).toMatchObject({ action: "resumed", fields: [] });
        expect(plan.kind === "planned" ? plan.effects : undefined).toStrictEqual({
            refresh: ["a"],
            stop: [],
            forget: [],
        });
    });

    it("records a text edit as lengths, and refreshes the thread", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const plan = planChange(
            [thread("a", { body: "8 chars." })],
            { kind: "editText", configName: "a", texts: { body: "twelve chars", endNote: "Moved" } },
            MODERATOR_CONTEXT,
        );

        expect(entryOf(plan)).toMatchObject({
            action: "changed",
            fields: [
                { field: "endNote", before: undefined, after: "5 characters" },
                { field: "body", before: "8 characters", after: "12 characters" },
            ],
        });
        expect(plan.kind === "planned" ? plan.effects.refresh : undefined).toStrictEqual(["a"]);
    });

    it("plans an add, and refreshes a running new thread only", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const running = planChange([thread("a")], { kind: "add", config: thread("b") }, MODERATOR_CONTEXT);
        const paused = planChange(
            [thread("a")],
            { kind: "add", config: thread("b", { enabled: false }) },
            MODERATOR_CONTEXT,
        );

        expect(entryOf(running)).toMatchObject({ action: "added", configName: "b" });
        expect(running.kind === "planned" ? running.effects.refresh : undefined).toStrictEqual(["b"]);
        expect(paused.kind === "planned" ? paused.effects.refresh : undefined).toStrictEqual([]);
    });

    it("plans a delete, which forgets the thread", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const plan = planChange([thread("a"), thread("b")], { kind: "delete", configName: "a" }, MODERATOR_CONTEXT);

        expect(entryOf(plan)).toMatchObject({ action: "deleted", configName: "a" });
        expect(plan.kind === "planned" ? [plan.configs, plan.effects] : undefined).toStrictEqual([
            [thread("b")],
            { refresh: [], stop: [], forget: ["a"] },
        ]);
    });

    it.for<readonly [string, ThreadChange, ListProblem]>([
        [
            "an add under a taken name",
            { kind: "add", config: thread("a", { title: "Other" }) },
            { kind: "nameTaken", configName: "a" },
        ],
        [
            "an edit of a deleted thread",
            { kind: "edit", configName: "gone", settings: settingsOf(thread("gone")) },
            { kind: "deleted", configName: "gone" },
        ],
        [
            "a delete of a deleted thread",
            { kind: "delete", configName: "gone" },
            { kind: "deleted", configName: "gone" },
        ],
        [
            "an edit with an empty title",
            { kind: "edit", configName: "a", settings: { ...settingsOf(thread("a")), title: " " } },
            {
                kind: "config",
                problem: { kind: "invalidValue", configName: "a", reason: "its title is empty", field: "title" },
            },
        ],
        [
            "a frequency without a post time",
            {
                kind: "edit",
                configName: "a",
                settings: { ...settingsOf(thread("a")), frequency: "daily", postTime: "" },
            },
            { kind: "config", problem: { kind: "incompleteSchedule", configName: "a" } },
        ],
        [
            "a post time that is not one",
            {
                kind: "edit",
                configName: "a",
                settings: { ...settingsOf(thread("a")), frequency: "daily", postTime: "9am" },
            },
            {
                kind: "config",
                problem: {
                    kind: "invalidValue",
                    configName: "a",
                    reason: "its post time is not a 24-hour UTC time such as 16:00",
                    field: "postTime",
                },
            },
        ],
        [
            "a comment cap below one",
            { kind: "edit", configName: "a", settings: { ...settingsOf(thread("a")), maxComments: 0 } },
            { kind: "config", problem: { kind: "invalidSchema", errors: "data/0/maxComments must be >= 1" } },
        ],
    ])("refuses %s", TEST_OPTIONS, ([, change, problem]: readonly [string, ThreadChange, ListProblem]): void => {
        expect.assertions(1);

        expect(planChange([thread("a")], change, MODERATOR_CONTEXT)).toStrictEqual({
            kind: "refused",
            problems: [problem],
        });
    });

    it("finds nothing to change in a save that changes nothing", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            planChange(
                [thread("a")],
                { kind: "edit", configName: "a", settings: settingsOf(thread("a")) },
                MODERATOR_CONTEXT,
            ),
        ).toStrictEqual({ kind: "unchanged" });
    });

    it("finds nothing to change in adding a thread the list already holds exactly", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(planChange([thread("a")], { kind: "add", config: thread("a") }, MODERATOR_CONTEXT)).toStrictEqual({
            kind: "unchanged",
        });
        expect(
            planChange([thread("a")], { kind: "add", config: thread("a", { title: "Other" }) }, MODERATOR_CONTEXT),
        ).toStrictEqual({ kind: "refused", problems: [{ kind: "nameTaken", configName: "a" }] });
    });

    it("reads unset fields stored as null as unset, so a save of them changes nothing", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const stored: ThreadConfig = { ...thread("a"), postTime: null, slot: null, endNote: null, lockOnRefresh: null };

        expect(
            planChange(
                [stored, thread("b", { sticky: null })],
                { kind: "edit", configName: "a", settings: settingsOf(thread("a")) },
                MODERATOR_CONTEXT,
            ),
        ).toStrictEqual({ kind: "unchanged" });
    });

    it.for<readonly [string, ThreadConfig, ThreadSettings]>([
        [
            "sticky and the lock turned off, with no slot",
            thread("a", { sticky: false, lockOnRefresh: false }),
            settingsOf(thread("a")),
        ],
        [
            "a slot with sticky left out",
            thread("a", { slot: 2 }),
            { ...settingsOf(thread("a")), slot: 2, sticky: true },
        ],
    ])("reads %s as the form saves it, so a save of it changes nothing", TEST_OPTIONS, ([, stored, settings]): void => {
        expect.assertions(1);

        expect(planChange([stored], { kind: "edit", configName: "a", settings }, MODERATOR_CONTEXT)).toStrictEqual({
            kind: "unchanged",
        });
    });

    it("still refuses a slot beside sticky turned off", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            planChange([], { kind: "add", config: thread("a", { slot: 2, sticky: false }) }, MODERATOR_CONTEXT),
        ).toStrictEqual({
            kind: "refused",
            problems: [
                {
                    kind: "config",
                    problem: {
                        kind: "invalidValue",
                        configName: "a",
                        reason: "it sets a slot but turns sticky off",
                        field: "pin",
                    },
                },
            ],
        });
    });

    it("names the app as the moderator of a change no moderator made", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const plan = planChange([], { kind: "add", config: thread("a") }, { at: PLANNED_AT, moderator: undefined });

        expect(entryOf(plan)).toMatchObject({ moderator: "Sticky Manager" });
    });
});
