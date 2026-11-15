import { describe, expect, it } from "vitest";
import {
    MODERATOR_CONTEXT,
    PLANNED_AT,
    settingsOf,
    TEN_RUNNING,
    thread,
} from "../../../tests/support/threadChangeFixtures.js";
import { diffLists } from "./changeEntry.js";
import { listProblems } from "./listProblems.js";
import { planChange } from "./threadChange.js";
import type { ThreadConfig } from "./threadConfig.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ELEVEN_RUNNING = [...TEN_RUNNING, thread("t10")];
const TWELVE_RUNNING = [...ELEVEN_RUNNING, thread("t11")];
// Thirteen bodies of 39,000 characters fill more than the backup's 500,000; twelve do not. Fourteen less one still do.
const BIG_BODY = "x".repeat(39_000);
const BIG = Array.from({ length: 14 }, (_unused: unknown, index: number): ThreadConfig =>
    thread(`big${String(index)}`, { enabled: false, body: BIG_BODY }),
);

describe("planChange against the whole list", (): void => {
    it("refuses an eleventh running thread with the roadmap's wording", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(planChange(TEN_RUNNING, { kind: "add", config: thread("eleventh") }, MODERATOR_CONTEXT)).toStrictEqual({
            kind: "refused",
            problems: [{ kind: "tooManyRunning", count: 11 }],
        });
    });

    it("adds a paused thread past ten running", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const plan = planChange(
            TEN_RUNNING,
            { kind: "add", config: thread("eleventh", { enabled: false }) },
            MODERATOR_CONTEXT,
        );

        expect(plan.kind).toBe("planned");
    });

    it(
        "lets an over-ten list from the upgrade shrink, and saves an unrelated edit with a warning",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            const pause = planChange(
                TWELVE_RUNNING,
                { kind: "edit", configName: "t11", settings: { ...settingsOf(thread("t11")), enabled: false } },
                MODERATOR_CONTEXT,
            );
            const edit = planChange(
                TWELVE_RUNNING,
                { kind: "edit", configName: "t0", settings: { ...settingsOf(thread("t0")), title: "New" } },
                MODERATOR_CONTEXT,
            );

            expect(pause.kind === "planned" ? pause.warnings : undefined).toStrictEqual([
                { kind: "tooManyRunning", count: 11 },
            ]);
            expect(edit.kind === "planned" ? edit.warnings : undefined).toStrictEqual([
                { kind: "tooManyRunning", count: 12 },
            ]);
            expect(
                planChange(
                    [...ELEVEN_RUNNING, thread("t11", { enabled: false })],
                    { kind: "edit", configName: "t11", settings: settingsOf(thread("t11")) },
                    MODERATOR_CONTEXT,
                ),
            ).toStrictEqual({ kind: "refused", problems: [{ kind: "tooManyRunning", count: 12 }] });
        },
    );

    it(
        "counts a paused thread's slot, and refuses resuming a thread whose slot another holds",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            const holder = thread("a", { slot: 1, sticky: true });
            const waiting = thread("b", { slot: 1, sticky: true, enabled: false });
            const editA = planChange(
                [holder, waiting],
                { kind: "edit", configName: "a", settings: { ...settingsOf(holder), title: "New" } },
                MODERATOR_CONTEXT,
            );
            const resumeB = planChange(
                [holder, waiting],
                { kind: "edit", configName: "b", settings: { ...settingsOf(waiting), enabled: true } },
                MODERATOR_CONTEXT,
            );
            const addC = planChange(
                [holder],
                { kind: "add", config: thread("c", { slot: 1, sticky: true, enabled: false }) },
                MODERATOR_CONTEXT,
            );

            expect(editA.kind === "planned" ? editA.warnings : undefined).toStrictEqual([
                { kind: "sharedSlot", slot: 1, configNames: ["a", "b"] },
            ]);
            expect(resumeB).toStrictEqual({
                kind: "refused",
                problems: [{ kind: "sharedSlot", slot: 1, configNames: ["a", "b"] }],
            });
            expect(addC).toStrictEqual({
                kind: "refused",
                problems: [{ kind: "sharedSlot", slot: 1, configNames: ["a", "c"] }],
            });
        },
    );

    it("refuses a seventh pinned thread, paused or not", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const six = Array.from({ length: 6 }, (_unused: unknown, index: number): ThreadConfig =>
            thread(`p${String(index)}`, { sticky: true }),
        );

        expect(
            planChange(six, { kind: "add", config: thread("p6", { sticky: true, enabled: false }) }, MODERATOR_CONTEXT),
        ).toStrictEqual({
            kind: "refused",
            problems: [{ kind: "tooManyPinned", count: 7 }],
        });
    });

    it(
        "refuses a change that would take the backup past its limit, and allows one that shrinks it",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(2);

            expect(
                planChange(BIG.slice(0, 12), { kind: "add", config: BIG[12] ?? thread("x") }, MODERATOR_CONTEXT),
            ).toMatchObject({
                kind: "refused",
                problems: [{ kind: "backupTooLarge" }],
            });
            expect(planChange(BIG, { kind: "delete", configName: "big0" }, MODERATOR_CONTEXT)).toMatchObject({
                kind: "planned",
                warnings: [{ kind: "backupTooLarge" }],
            });
        },
    );
});

describe("planChange for a replacement of the whole list", (): void => {
    it("plans an import that adds, pauses and deletes", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const plan = planChange(
            [thread("a"), thread("b")],
            {
                kind: "replace",
                configs: [thread("a", { enabled: false }), thread("c")],
                source: "import",
                revisionId: undefined,
            },
            MODERATOR_CONTEXT,
        );

        expect(plan).toStrictEqual({
            kind: "planned",
            configs: [thread("a", { enabled: false }), thread("c")],
            entry: {
                kind: "replace",
                at: PLANNED_AT,
                moderator: "mod_user",
                source: "import",
                revisionId: undefined,
                added: ["c"],
                changed: [],
                deleted: ["b"],
                paused: ["a"],
                resumed: [],
            },
            effects: { refresh: ["c"], stop: ["a"], forget: ["b"] },
            warnings: [],
        });
    });

    it.for<readonly [string, readonly ThreadConfig[]]>([
        ["eleven running", ELEVEN_RUNNING],
        ["a duplicate name", [thread("a"), thread("a", { title: "Other" })]],
        ["a paused thread sharing a slot", [thread("a", { slot: 2 }), thread("b", { slot: 2, enabled: false })]],
        ["a thread with an empty title", [thread("a", { title: "" })]],
    ])("refuses an import with %s", TEST_OPTIONS, ([, configs]: readonly [string, readonly ThreadConfig[]]): void => {
        expect.assertions(1);

        expect(
            planChange([], { kind: "replace", configs, source: "import", revisionId: undefined }, MODERATOR_CONTEXT)
                .kind,
        ).toBe("refused");
    });

    it(
        "stores a restore over ten running, with a warning, and refuses one today's checks refuse",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(2);

            const restore = planChange(
                [],
                { kind: "replace", configs: ELEVEN_RUNNING, source: "restore", revisionId: "rev-9" },
                { at: PLANNED_AT, moderator: undefined },
            );
            const broken = planChange(
                [],
                { kind: "replace", configs: [thread("a", { title: "" })], source: "restore", revisionId: "rev-9" },
                { at: PLANNED_AT, moderator: undefined },
            );

            expect(restore.kind === "planned" ? restore.warnings : undefined).toStrictEqual([
                { kind: "tooManyRunning", count: 11 },
            ]);
            expect(broken).toStrictEqual({
                kind: "refused",
                problems: [
                    {
                        kind: "config",
                        problem: {
                            kind: "invalidValue",
                            configName: "a",
                            reason: "its title is empty",
                            field: "title",
                        },
                    },
                ],
            });
        },
    );
});

describe(listProblems, (): void => {
    it("finds none in a list within every limit", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(listProblems([...TEN_RUNNING, thread("paused", { enabled: false, slot: 1 })])).toStrictEqual([]);
    });
});

describe(diffLists, (): void => {
    it("names a thread changed when any setting or text differs, and only then", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(
            diffLists(
                [thread("a"), thread("b"), thread("c", { enabled: false })],
                [thread("a"), thread("b", { body: "new" }), thread("c")],
            ),
        ).toStrictEqual({ added: [], changed: ["b"], deleted: [], paused: [], resumed: ["c"] });
    });
});
