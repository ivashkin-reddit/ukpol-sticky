import { describe, expect } from "vitest";
import { FULL_GUIDE_URL } from "../src/ui/help/helpTopics.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { createHarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// Help through the real routes, composition and moderator listing: delivered twice, each answers the same.

const MENU_BODY = { location: "subreddit", targetId: "t5_testsub" };

describe("help on Devvit's harness", (): void => {
    devvitIt(
        "opens on Getting started from the menu item, the same each time",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            const world = createHarnessWorld(undefined);

            const first = await world.deliver("/internal/menu/help", MENU_BODY);
            const second = await world.deliver("/internal/menu/help", MENU_BODY);

            expect(first.body).toHaveProperty(["showForm", "name"], "helpForm");
            expect(first.body).toHaveProperty(["showForm", "form", "fields", 1, "label"], "Getting started");
            expect(second).toStrictEqual(first);
        },
    );

    devvitIt.for<readonly [string, string, Readonly<Record<string, unknown>>, string]>([
        [
            "the topic chosen",
            "/internal/forms/help",
            { topic: ["pins"], topicText: "x" },
            "Pins, slots and Pin to slot",
        ],
        ["help from the threads form", "/internal/forms/threads", { open: ["action:help"] }, "Managing threads"],
    ])("shows %s", TEST_OPTIONS, async ([, path, body, label]): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = createHarnessWorld(undefined);

        await expect(world.deliver(path, body)).resolves.toHaveProperty(
            ["body", "showForm", "form", "fields", 1, "label"],
            label,
        );
    });

    devvitIt("navigates to the full guide", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = createHarnessWorld(undefined);

        await expect(world.deliver("/internal/forms/help", { topic: ["full-guide"] })).resolves.toStrictEqual({
            status: 200,
            body: { navigateTo: FULL_GUIDE_URL },
        });
    });

    devvitIt("refuses a user who is not a moderator", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        silenceConsole("warn");
        const world = createHarnessWorld(undefined, { username: "someone", moderator: false });

        await expect(world.deliver("/internal/menu/help", MENU_BODY)).resolves.toStrictEqual({
            status: 200,
            body: { showToast: "Only moderators of r/testsub can see Sticky Manager's help." },
        });
    });
});
