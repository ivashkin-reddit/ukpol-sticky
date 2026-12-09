import { describe, expect, it } from "vitest";
import { fieldNamed, fieldNames, optionLabels, optionValues } from "../tests/support/formFields.js";
import type { ThreadConfig } from "./configuration/index.js";
import { layOutDelete } from "./deleteForm.js";
import type { DeleteView } from "./deleteForm.js";
import { THREAD_PROMPTS } from "./fieldPrompts.js";
import type { LivePostView } from "./rotation/index.js";
import { settingsValuesOf } from "./threadFields.js";
import { layOutAdd, layOutThread, layOutThreads } from "./threadForms.js";
import type { ThreadView } from "./threadForms.js";
import { settingsFieldFingerprints } from "./threadMerge.js";
import { threadToken } from "./threadTokens.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FP = "0123456789abcdef";
/** A thread with no schedule: it rotates only at its comment cap. */
const UNSCHEDULED: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread {{date d MMMM}}",
    slot: 1,
    sticky: true,
    maxComments: 500,
    body: "Body",
};
const REGULAR_MT: ThreadConfig = { ...UNSCHEDULED, frequency: "sundays", postTime: "16:00" };
const WC_01: ThreadConfig = { ...UNSCHEDULED, name: "wc-01", enabled: false, slot: 3 };
const UNPINNED: ThreadConfig = { ...REGULAR_MT, slot: null, sticky: false };
const LIVE_POST: LivePostView = {
    postId: "t3_live",
    title: "Weekly megathread 15 November",
    body: "Body",
    numberOfComments: 312,
    ownText: undefined,
};

function threadView(fields: Partial<ThreadView> = {}): ThreadView {
    return {
        config: REGULAR_MT,
        fingerprint: FP,
        livePost: LIVE_POST,
        holders: [{ slot: 3, configName: "wc-01" }],
        values: undefined,
        help: {},
        notice: undefined,
        ...fields,
    };
}

describe(layOutThreads, (): void => {
    it("lists each thread, then offers each one, Add and Import", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const form = layOutThreads({ configs: [REGULAR_MT, WC_01], problems: ["A problem."], notice: "A notice." });

        expect(form.description).toBe("A notice. 1 of 10 running, 1 paused. A problem.");
        expect(fieldNamed(form.fields, "threads")).toStrictEqual({
            type: "paragraph",
            name: "threads",
            label: "Threads",
            defaultValue: "regular-mt: running, Sundays 16:00 UTC, slot 1\nwc-01: paused",
            disabled: true,
        });
        expect(optionValues(form.fields, "open")).toStrictEqual([
            "thread:regular-mt",
            "thread:wc-01",
            "action:add",
            "action:import",
        ]);
        expect(fieldNamed(form.fields, "open")).toMatchObject({ required: true, label: "Open" });
    });

    it("says when there are no threads yet, offering Add and Import", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutThreads({ configs: [], problems: [], notice: undefined });

        expect(form.description).toBe("0 of 10 running. No managed threads yet.");
        expect(fieldNames(form.fields)).toStrictEqual(["open"]);
        expect(optionLabels(form.fields, "open")).toStrictEqual(["Add a thread", "Import thread configs"]);
    });

    it("offers only Import when the stored thread configs cannot be read", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const form = layOutThreads({ configs: "unreadable", problems: [], notice: undefined });

        expect(form.description).toBe(
            "Sticky Manager can't read its stored thread configs. Restore the latest backup with Import.",
        );
        expect(optionValues(form.fields, "open")).toStrictEqual(["action:import"]);
    });
});

describe(layOutThread, (): void => {
    it("carries the thread in a disabled one-option select, then every setting and Then", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutThread(threadView());
        const token = threadToken(FP, "regular-mt", settingsFieldFingerprints(REGULAR_MT));

        expect(form.fields[0]).toStrictEqual({
            type: "select",
            name: "thread",
            label: "Thread",
            options: [{ label: "regular-mt", value: token }],
            defaultValue: [token],
            disabled: true,
            required: true,
        });
        expect(fieldNames(form.fields)).toStrictEqual([
            "thread",
            "title",
            "frequency",
            "postTime",
            "maxComments",
            "ageLimit",
            "pin",
            "lockOnRefresh",
            "then",
        ]);
        expect(form.description).toBe(
            'Change regular-mt\'s settings, then choose what Continue does. Running. Live post: "Weekly megathread 15 November", 312 of 500 comments.',
        );
    });

    it("shows the stored settings, naming each slot another thread holds", TEST_OPTIONS, (): void => {
        expect.assertions(4);

        const form = layOutThread(threadView());

        expect(fieldNamed(form.fields, "frequency")?.defaultValue).toStrictEqual(["sundays"]);
        expect(optionLabels(form.fields, "frequency")).toStrictEqual([
            "Daily",
            "Mondays",
            "Tuesdays",
            "Wednesdays",
            "Thursdays",
            "Fridays",
            "Saturdays",
            "Sundays",
            "Only at the comment cap",
            "One-off: never replaced",
        ]);
        expect(fieldNamed(form.fields, "pin")?.defaultValue).toStrictEqual(["1"]);
        expect(optionLabels(form.fields, "pin")).toStrictEqual([
            "Not pinned",
            "Same slot as the last live post",
            "Slot 1 (old.reddit sticky)",
            "Slot 2 (old.reddit sticky)",
            "Slot 3: wc-01's",
            "Slot 4",
            "Slot 5",
            "Slot 6",
        ]);
    });

    it(
        "shows the moderator's values again, each field's help in place of its standing help",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(4);

            const form = layOutThread(
                threadView({
                    values: { ...settingsValuesOf(REGULAR_MT), title: "Mine" },
                    help: { title: "u/other_mod changed this at 2026-11-15 10:02 UTC; it is now Theirs." },
                    notice: "A notice.",
                }),
            );

            expect(fieldNamed(form.fields, "title")).toMatchObject({
                defaultValue: "Mine",
                helpText: "u/other_mod changed this at 2026-11-15 10:02 UTC; it is now Theirs.",
            });
            expect(fieldNamed(form.fields, "postTime")?.helpText).toBe(
                "HH:mm, 24-hour, in UTC: 16:00 is 4pm in winter and 5pm in British Summer Time. Ignored for Only at the comment cap and One-off.",
            );
            expect(fieldNamed(form.fields, "then")?.defaultValue).toStrictEqual(["save"]);
            expect(
                form.description?.startsWith(
                    "Change regular-mt's settings, then choose what Continue does. A notice. Running.",
                ),
            ).toBe(true);
        },
    );
});

describe(layOutDelete, (): void => {
    function deleteView(fields: Partial<DeleteView> = {}): DeleteView {
        return { config: REGULAR_MT, fingerprint: FP, livePost: LIVE_POST, unsavedEdits: false, ...fields };
    }

    it(
        "says what deleting forgets and keeps, and asks to end it first, delete it or keep it",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(3);

            const form = layOutDelete(deleteView());

            expect(form.description).toBe(
                'Deleting is final. Sticky Manager forgets regular-mt. Its live post "Weekly megathread 15 November" stays as it is, pinned and open, and its slot is free for Pin to slot. A thread added later under the same name starts with a new post.',
            );
            expect(fieldNamed(form.fields, "confirm")).toStrictEqual({
                type: "select",
                name: "confirm",
                label: "Choice",
                options: [
                    {
                        label: "End regular-mt, then delete it: its live post gets its final note, is unpinned and locked",
                        value: "end-then-delete",
                    },
                    { label: "Delete regular-mt: its live post stays pinned and open", value: "delete" },
                    { label: "Keep regular-mt", value: "keep" },
                ],
                required: true,
                helpText: THREAD_PROMPTS.deleteConfirm,
            });
            expect(optionValues(form.fields, "thread")).toStrictEqual([threadToken(FP, "regular-mt")]);
        },
    );

    it.for<readonly [string, Partial<DeleteView>, string]>([
        ["no live post", { livePost: undefined }, "It has no live post."],
        [
            "an unpinned thread's live post",
            { config: UNPINNED },
            'Its live post "Weekly megathread 15 November" stays as it is, open.',
        ],
        ["unsaved edits", { unsavedEdits: true }, "Your changes in the thread form were not saved."],
    ])("words %s", TEST_OPTIONS, ([, fields, sentence]): void => {
        expect.assertions(1);

        expect(layOutDelete(deleteView(fields)).description).toContain(sentence);
    });
});

describe(layOutAdd, (): void => {
    it("asks for a name, every setting and text, and how the thread starts", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutAdd({ values: undefined, holders: [], help: {}, notice: undefined });

        expect(fieldNames(form.fields)).toStrictEqual([
            "name",
            "title",
            "frequency",
            "postTime",
            "maxComments",
            "ageLimit",
            "pin",
            "lockOnRefresh",
            "body",
            "endNote",
            "finalNote",
            "start",
        ]);
        expect(fieldNamed(form.fields, "start")).toMatchObject({
            defaultValue: ["running"],
            options: [
                { label: "Running now: its first live post appears in a few seconds", value: "running" },
                { label: "Paused", value: "paused" },
            ],
        });
        expect(fieldNamed(form.fields, "name")?.helpText).toBe("Up to 64 characters. Fixed once created.");
    });

    it("shows the moderator's values again, with each field's help", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        const form = layOutAdd({
            values: {
                ...settingsValuesOf(REGULAR_MT),
                name: "regular-mt",
                body: "Body",
                endNote: "",
                finalNote: "",
                start: "paused",
            },
            holders: [],
            help: { name: "A thread named regular-mt already exists." },
            notice: "A notice.",
        });

        expect(fieldNamed(form.fields, "name")).toMatchObject({
            defaultValue: "regular-mt",
            helpText: "A thread named regular-mt already exists.",
        });
        expect(fieldNamed(form.fields, "start")?.defaultValue).toStrictEqual(["paused"]);
        expect(form.description).toBe(
            "A new managed thread: its settings, its text, and whether it starts now. A notice.",
        );
    });
});
