import type { UiResponse } from "@devvit/web/shared";
import type { ThreadConfig } from "../../../configuration/views.js";
import { choiceField } from "../../shared/selectFields.js";
import { THREAD_FORM_NAMES, START, PIN, settingsValuesOf, textValuesOf } from "../fields/threadFields.js";
import type { ThreadFormContext } from "../forms/threadAccess.js";
import { readThreads, showAdd, showThreads } from "../forms/threadViews.js";
import { offerRecovery } from "../imports/recovery.js";

const DAILY_CAP = 1500;
const WEEKLY_CAP = 1000;
const NEWS_CAP = 2000;
const EVENT_HOURS = 12;
const EVENT_CAP = 3000;
const BASE = { name: "", enabled: false, body: "Share your questions and updates here.", lockOnRefresh: true };
const STARTERS: readonly ThreadConfig[] = [
    {
        ...BASE,
        name: "Daily discussion",
        title: "Daily discussion — {{date d MMMM yyyy}}",
        frequency: "daily",
        postTime: "08:00",
        maxComments: DAILY_CAP,
    },
    {
        ...BASE,
        name: "Weekly discussion",
        title: "Weekly discussion — {{date d MMMM yyyy}}",
        frequency: "sundays",
        postTime: "16:00",
        maxComments: WEEKLY_CAP,
    },
    { ...BASE, name: "Breaking news", title: "Breaking news", maxComments: NEWS_CAP },
    {
        ...BASE,
        name: "One-off event",
        title: "Event discussion",
        frequency: "one-off",
        ageLimit: EVENT_HOURS,
        maxComments: EVENT_CAP,
    },
];
type Option = Readonly<{ label: string; value: string }>;
function choose(configs: readonly ThreadConfig[]): UiResponse {
    const options = [
        ...STARTERS.map((item: ThreadConfig): Option => ({ label: item.name, value: `template:${item.name}` })),
        ...configs.map((item: ThreadConfig): Option => ({
            label: `Duplicate ${item.name}`,
            value: `duplicate:${item.name}`,
        })),
    ];
    return {
        showForm: {
            name: THREAD_FORM_NAMES.threads,
            form: {
                title: "Create a draft",
                description:
                    "Start with a template or copy a thread’s saved settings and text. Choose a new name. Drafts start paused and unpinned.",
                fields: [choiceField({ name: "open", label: "Start with", options, chosen: undefined }, {})],
                acceptLabel: "Open draft",
                cancelLabel: "Cancel",
            },
        },
    };
}
async function fromSource(
    open: string,
    configs: readonly ThreadConfig[],
    context: ThreadFormContext<"menu">,
): Promise<UiResponse> {
    if (open === "action:drafts") {
        return choose(configs);
    }
    const options = open.startsWith("template:") ? STARTERS : configs;
    const source = options.find((item: ThreadConfig): boolean => item.name === open.slice(open.indexOf(":") + 1));
    if (source === undefined) {
        return choose(configs);
    }
    const values = {
        ...settingsValuesOf(source),
        ...textValuesOf(source),
        name: "",
        pin: PIN.none,
        start: START.paused,
    };
    return await showAdd(
        { values, help: {}, notice: "Unsaved draft. Choose a new name and check the schedule." },
        context,
    );
}

export async function draft(open: string, context: ThreadFormContext<"menu">): Promise<UiResponse> {
    const recovery = await offerRecovery(context);
    if (recovery !== undefined) {
        return recovery;
    }
    const configs = await readThreads(context);
    if (configs === "unreadable") {
        return await showThreads(context, undefined);
    }
    return await fromSource(open, configs, context);
}
