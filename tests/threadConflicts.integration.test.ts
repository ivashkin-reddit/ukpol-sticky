import { describe, expect } from "vitest";
import { THREAD_FIELDS } from "../src/ui/threads/fields/threadFields.js";
import { it as devvitIt } from "./support/devvitTest.js";
import {
    managedWorld,
    MANAGED_REGULAR_MT as REGULAR_MT,
    storedThread,
    threadFormBody,
} from "./support/harnessManagement.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// Two moderators changing one thread on Devvit's harness: the real routes, the real adapters, read back through them.

describe("a thread form that meets another moderator's change, on the harness", (): void => {
    devvitIt("comes back merged, so saving it again keeps both changes", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        // The playtest's step 4: two forms opened on regular-mt; one saves a title, then the other a comment cap.
        const { world } = await managedWorld([REGULAR_MT]);
        silenceConsole("warn");
        await world.deliver("/internal/forms/thread", threadFormBody(REGULAR_MT, { title: "New title" }));
        const met = await world.deliver("/internal/forms/thread", threadFormBody(REGULAR_MT, { maxComments: 1000 }));
        const current = (await storedThread(world.context, "regular-mt")) ?? REGULAR_MT;

        // The form shown again: the other moderator's title, this moderator's cap, and the thread as it stands now.
        expect(met.body).toHaveProperty(["showForm", "form", "fields", 1, "defaultValue"], "New title");
        expect(met.body).toHaveProperty(["showForm", "form", "fields", 5, "defaultValue"], 1000);
        expect(met.body).toHaveProperty(
            ["showForm", "form", "fields", 0, "defaultValue"],
            threadFormBody(current)[THREAD_FIELDS.thread],
        );

        // Saved again as shown, it keeps both.
        await world.deliver("/internal/forms/thread", threadFormBody(current, { maxComments: 1000 }));

        await expect(storedThread(world.context, "regular-mt")).resolves.toMatchObject({
            title: "New title",
            maxComments: 1000,
        });
    });
});
