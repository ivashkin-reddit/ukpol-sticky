import { describe, expect } from "vitest";
import type { ThreadConfig } from "../src/configuration/index.js";
import { listBackupJobs } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { fieldNamed, optionValues, shownForm } from "./support/formFields.js";
import type { FieldView } from "./support/formFields.js";
import { readChanges, readStoredThreadConfigs } from "./support/harnessManagement.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import type { HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

const TEST_OPTIONS = { timeout: 5000 };
const THREADS = "/internal/forms/threads";
const ADD = "/internal/forms/add-thread";
const NAME = "First discussion";

async function install(): Promise<HarnessWorld> {
    freezeDate("2026-11-15T10:00:00Z");
    silenceConsole("log");
    const world = createHarnessWorld(undefined);
    const installed = await world.deliver("/internal/triggers/app-install", { type: "AppInstall" });
    if (installed.status !== 200) {
        throw new Error("Expected a fresh installation");
    }
    return world;
}

/** Submit the defaults the form actually offers, including the client's zero for a blank number. */
function defaults(fields: readonly FieldView[]): Readonly<Record<string, unknown>> {
    const values: Record<string, unknown> = {};
    for (const field of fields) {
        if (field.name !== undefined) {
            values[field.name] = field.type === "number" ? (field.defaultValue ?? 0) : field.defaultValue;
        }
    }
    return values;
}

type Activity = Readonly<{ configs: readonly ThreadConfig[]; changes: number; backupJobs: number }>;
const EMPTY: Activity = { configs: [], changes: 0, backupJobs: 0 };

async function activity(context: HarnessWorld["context"]): Promise<Activity> {
    return {
        configs: await readStoredThreadConfigs(context),
        changes: (await readChanges(context, "thread")).length,
        backupJobs: (await listBackupJobs()).length,
    };
}

const NEWS = {
    name: NAME,
    title: "News",
    body: "Updates",
    frequency: ["comment-cap"],
    maxComments: 100,
    pin: ["none"],
    lockOnRefresh: true,
};

type Starter = Pick<ThreadConfig, "title" | "frequency" | "postTime" | "maxComments" | "ageLimit">;

describe("first use of Sticky Manager threads", (): void => {
    devvitIt("offers four starter templates on a new installation", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const world = await install();
        const picker = await world.deliver(THREADS, { open: ["action:drafts"] });

        expect(optionValues(shownForm(picker.body)?.fields ?? [], "open")).toStrictEqual([
            "template:Daily discussion",
            "template:Weekly discussion",
            "template:Breaking news",
            "template:One-off event",
        ]);
        await expect(activity(world.context)).resolves.toStrictEqual(EMPTY);
        expect(world.submitPost).not.toHaveBeenCalled();
    });

    devvitIt.for<readonly [string, Starter]>([
        [
            "Daily discussion",
            {
                title: "Daily discussion — {{date d MMMM yyyy}}",
                frequency: "daily",
                postTime: "08:00",
                maxComments: 1500,
            },
        ],
        [
            "Weekly discussion",
            {
                title: "Weekly discussion — {{date d MMMM yyyy}}",
                frequency: "sundays",
                postTime: "16:00",
                maxComments: 1000,
            },
        ],
        ["Breaking news", { title: "Breaking news", maxComments: 2000 }],
        ["One-off event", { title: "Event discussion", frequency: "one-off", maxComments: 3000, ageLimit: 12 }],
    ])("saves the %s template once, paused and unpinned", TEST_OPTIONS, async ([label, expected]): Promise<void> => {
        expect.assertions(5);

        const world = await install();
        const draft = await world.deliver(THREADS, { open: [`template:${label}`] });
        const values = defaults(shownForm(draft.body)?.fields ?? []);

        expect(values).toMatchObject({ start: ["paused"], pin: ["none"] });
        await expect(activity(world.context)).resolves.toStrictEqual(EMPTY);

        const delivered = await world.deliverTwice(ADD, { ...values, name: NAME });
        const refresh = await world.deliver("/internal/jobs/refresh", {
            name: "RefreshStickyPosts",
            data: { configName: NAME },
        });

        expect([...delivered, refresh.status]).toStrictEqual([200, 200, 200]);
        await expect(activity(world.context)).resolves.toStrictEqual({
            configs: [
                {
                    name: NAME,
                    enabled: false,
                    ...expected,
                    lockOnRefresh: true,
                    body: "Share your questions and updates here.",
                },
            ],
            changes: 1,
            backupJobs: 1,
        });
        expect(world.submitPost).not.toHaveBeenCalled();
    });

    devvitIt.for<readonly [string, Readonly<Record<string, unknown>>]>([
        ["blank submission", {}],
        ["missing start", NEWS],
        ["unknown start", { ...NEWS, start: ["later"] }],
        ["ambiguous start", { ...NEWS, start: ["running", "paused"] }],
    ])("redisplays a paused draft for a %s", TEST_OPTIONS, async ([, body]): Promise<void> => {
        expect.assertions(4);

        const world = await install();
        silenceConsole("warn");
        const refused = await world.deliver(ADD, body);
        const again = shownForm(refused.body);

        expect(again?.title).toBe("Add a thread");
        expect(fieldNamed(again?.fields ?? [], "start")?.defaultValue).toStrictEqual(["paused"]);
        await expect(activity(world.context)).resolves.toStrictEqual(EMPTY);
        expect(world.submitPost).not.toHaveBeenCalled();
    });

    devvitIt("leaves an unconfirmed first start unsaved", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        const world = await install();
        const draft = await world.deliver(THREADS, { open: ["action:add"] });
        const values = defaults(shownForm(draft.body)?.fields ?? []);

        expect(values).toMatchObject({ start: ["paused"], pin: ["none"] });

        const review = await world.deliver(ADD, { ...NEWS, start: ["running"] });
        const form = shownForm(review.body);

        expect(form?.acceptLabel).toBe("Confirm and start");
        expect(form?.cancelLabel).toBe("Cancel");
        await expect(activity(world.context)).resolves.toStrictEqual(EMPTY);
        expect(world.submitPost).not.toHaveBeenCalled();
    });
});
