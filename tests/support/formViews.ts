import type { Form } from "@devvit/web/shared";
import type { ThreadConfig } from "../../src/configuration/index.js";
import type { ThreadConfigsStatus } from "../../src/configuration/views.js";
import type { LivePostView } from "../../src/rotation/index.js";
import type { OwnTextRecord, ReadableThreadStatus } from "../../src/rotation/views.js";
import { layOutHelp } from "../../src/ui/help/helpForm.js";
import { GETTING_STARTED } from "../../src/ui/help/helpTopics.js";
import { layOutPinForm } from "../../src/ui/pins/pinForm.js";
import { layOutStatus } from "../../src/ui/status/statusForm.js";
import { layOutLivePostText, layOutText } from "../../src/ui/threads/editing/textForms.js";
import { layOutAdd, layOutThread, layOutThreads } from "../../src/ui/threads/forms/threadForms.js";
import { layOutImport, layOutImportSummary, PASTE_LABEL } from "../../src/ui/threads/imports/importForms.js";
import type { SummarisedImport } from "../../src/ui/threads/imports/importText.js";
import { layOutDelete } from "../../src/ui/threads/lifecycle/deleteForm.js";
import { layOutEndNow, layOutRotateNow } from "../../src/ui/threads/lifecycle/lifecycleForms.js";
import type { FieldView } from "./formFields.js";

// One of every form Sticky Manager shows, laid out from a typical view, for the tests that check every form at once.
// A new form joins EVERY_FORM.

const FP = "0123456789abcdef";
const NOW = new Date("2026-11-15T10:00:00Z");
const COMMENT_CAP = 500;
const COMMENTS = 312;
/** The slot the paused thread's pin holds. */
const PAUSED_SLOT = 3;
const AGE_LIMIT_HOURS = 48;
/** An imported thread's comment cap. */
const IMPORTED_CAP = 5;

/** A form field as the tests that check every form read it, a group's fields included. Every Devvit form field is one. */
export type FormFieldView = FieldView & Readonly<{ fields?: readonly FormFieldView[] }>;

/** A form as the tests that check every form read it. Every Devvit form is one. */
export type FormView = Readonly<{ fields: readonly FormFieldView[] }>;

const REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread {{date d MMMM}}",
    frequency: "sundays",
    postTime: "16:00",
    slot: 1,
    sticky: true,
    maxComments: COMMENT_CAP,
    body: "Body",
    endNote: "Continued in {{new post}}.",
};
const PAUSED: ThreadConfig = { ...REGULAR_MT, name: "wc-01", enabled: false, slot: PAUSED_SLOT };
const ENDED: ThreadConfig = { ...REGULAR_MT, name: "wc-02", enabled: false, ended: true, slot: null, sticky: null };
const ONE_OFF: ThreadConfig = {
    ...REGULAR_MT,
    name: "launch",
    frequency: "one-off",
    postTime: null,
    ageLimit: AGE_LIMIT_HOURS,
    finalNote: "Launch day is over.",
};
const OWN_TEXT: OwnTextRecord = { configName: "regular-mt", moderator: "mod_user", at: NOW };
const LIVE_POST: LivePostView = {
    postId: "t3_live",
    title: "Weekly megathread 15 November",
    body: "Own text",
    numberOfComments: COMMENTS,
    ownText: OWN_TEXT,
};
const SUMMARY: SummarisedImport = {
    kind: "summary",
    configs: [{ name: "wc-12", enabled: false, title: "T", maxComments: IMPORTED_CAP, body: "B" }],
    diff: { added: ["wc-12"], changed: [], deleted: [], paused: [], resumed: [] },
    changedFields: [],
    problems: [],
    listFingerprint: FP,
    textFingerprint: "fedcba9876543210",
    matchesStored: false,
    replacesUnreadable: false,
};
const THREAD_CONFIGS: ThreadConfigsStatus = {
    list: { kind: "readable", configs: [REGULAR_MT] },
    problems: [],
    backup: { kind: "current", savedAt: undefined },
};
const RUNNING: ReadableThreadStatus = {
    kind: "readable",
    configName: "regular-mt",
    lifecycle: "running",
    sunset: false,
    oneOff: false,
    hasDueTime: true,
    pin: { kind: "slot", slot: 1 },
    livePost: {
        kind: "readable",
        id: "t3_live",
        title: "Weekly megathread 15 November",
        slot: 1,
        createdAt: NOW,
        comments: COMMENTS,
        commentCap: COMMENT_CAP,
    },
    ownText: undefined,
    refreshStatus: {
        lastRefresh: { at: NOW, outcome: "succeeded" },
        lastSuccessAt: NOW,
        nextRefreshAt: new Date("2026-11-15T16:05:05Z"),
        nextRefreshReason: "to rotate it",
    },
    handover: undefined,
    attention: [],
};

/** Every form a moderator can be shown, by a name the tests print. */
export const EVERY_FORM: readonly (readonly [string, Form])[] = [
    ["threads", layOutThreads({ configs: [REGULAR_MT, PAUSED], problems: [], notice: undefined })],
    ["threads, unreadable", layOutThreads({ configs: "unreadable", problems: [], notice: undefined })],
    [
        "thread",
        layOutThread({
            config: REGULAR_MT,
            fingerprint: FP,
            livePost: LIVE_POST,
            holders: [{ slot: PAUSED_SLOT, configName: "wc-01" }],
            values: undefined,
            help: {},
            notice: undefined,
        }),
    ],
    [
        "paused thread",
        layOutThread({
            config: PAUSED,
            fingerprint: FP,
            livePost: undefined,
            holders: [],
            values: undefined,
            help: {},
            notice: undefined,
        }),
    ],
    [
        "ended thread",
        layOutThread({
            config: ENDED,
            fingerprint: FP,
            livePost: undefined,
            holders: [],
            values: undefined,
            help: {},
            notice: undefined,
        }),
    ],
    [
        "one-off thread",
        layOutThread({
            config: ONE_OFF,
            fingerprint: FP,
            livePost: LIVE_POST,
            holders: [],
            values: undefined,
            help: {},
            notice: undefined,
        }),
    ],
    ["delete", layOutDelete({ config: REGULAR_MT, fingerprint: FP, livePost: LIVE_POST, unsavedEdits: true })],
    [
        "End now",
        layOutEndNow({
            config: REGULAR_MT,
            fingerprint: FP,
            livePost: LIVE_POST,
            unsavedEdits: false,
            finalNote: undefined,
            help: {},
            notice: undefined,
        }),
    ],
    ["Rotate now", layOutRotateNow({ config: REGULAR_MT, fingerprint: FP, livePost: LIVE_POST, unsavedEdits: false })],
    ["add", layOutAdd({ values: undefined, holders: [], help: {}, notice: undefined })],
    [
        "text",
        layOutText({
            config: REGULAR_MT,
            fingerprint: FP,
            values: undefined,
            ownText: OWN_TEXT,
            help: {},
            notice: undefined,
        }),
    ],
    [
        "live post text",
        layOutLivePostText({
            configName: "regular-mt",
            livePost: LIVE_POST,
            fingerprint: FP,
            text: "Own text",
            help: {},
            notice: undefined,
        }),
    ],
    [
        "import",
        layOutImport({
            revisions: [
                { revisionId: "rev-1", reason: "2026-11-15 10:02 UTC, u/mod_user: changed regular-mt (title)" },
            ],
            source: "paste",
            text: "",
            help: {},
            notice: undefined,
        }),
    ],
    [
        "import summary",
        layOutImportSummary({
            summary: SUMMARY,
            source: "paste",
            sourceLabel: PASTE_LABEL,
            text: "- name: wc-12",
            notice: undefined,
        }),
    ],
    [
        "status",
        layOutStatus({
            now: NOW,
            threadConfigs: THREAD_CONFIGS,
            threads: { threads: [RUNNING], hourlyCheck: { scheduled: true, runs: undefined } },
            notice: undefined,
            changes: [],
        }),
    ],
    [
        "Pin to slot",
        layOutPinForm({
            post: { id: "t3_ama", title: "AMA" },
            highlights: {
                entries: [{ post: { id: "t3_live", title: "Weekly megathread" }, label: "megathread" }],
                wouldUnpin: { id: "t3_sixth", title: "Sixth" },
            },
            managedBy: undefined,
            notice: undefined,
        }),
    ],
    ["help", layOutHelp(GETTING_STARTED, undefined)],
];
