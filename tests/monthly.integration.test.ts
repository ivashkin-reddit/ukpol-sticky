import { expect, describe } from "vitest";
import { it as devvitIt } from "./support/devvitTest.js";
import {
    managedWorld,
    MANAGED_REGULAR_MT,
    readChanges,
    readStoredThreadConfigs,
    threadFormBody,
} from "./support/harnessManagement.js";
import { confirmStart } from "./support/preview.js";

const monthly = { ...MANAGED_REGULAR_MT, frequency: "monthly", monthly: "31" } as const;
const path = "/internal/forms/thread";
const OPTIONS = { timeout: 5000 };

describe("monthly threads through the app", (): void => {
    devvitIt(
        "shows the calendar rule in Status even before a paused thread has a job",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { world } = await managedWorld([{ ...monthly, enabled: false }]);
            const status = await world.deliver("/internal/menu/status", {});

            expect(JSON.stringify(status.body)).toContain("Monthly on day 31 at 16:00 UTC");
        },
    );
    devvitIt("identifies the account, slot and rendered title before starting", OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        const { world } = await managedWorld([monthly]);
        const result = await world.deliver(path, threadFormBody(monthly, { title: "Next", then: ["preview"] }));

        expect(JSON.stringify(result.body)).toContain(`Posting as u/${world.context.appSlug}`);
        expect(JSON.stringify(result.body)).toContain("Check Mod Tools");
        expect(JSON.stringify(result.body)).toContain("Requested slot 1.");
        expect(JSON.stringify(result.body)).toContain("Title if published now");
    });
    devvitIt("shows three dates and leaves previewed changes unsaved", OPTIONS, async (): Promise<void> => {
        expect.assertions(5);

        const { world } = await managedWorld([monthly]);
        const result = await world.deliver(path, threadFormBody(monthly, { title: "Next", then: ["preview"] }));

        expect(JSON.stringify(result.body)).toContain("2026-11-30 16:00 UTC");
        expect(JSON.stringify(result.body)).toContain("2026-12-31 16:00 UTC");
        expect(JSON.stringify(result.body)).toContain("2027-01-31 16:00 UTC");
        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([monthly]);
        await expect(readChanges(world.context, "thread")).resolves.toHaveLength(0);
    });
    devvitIt("preserves a monthly rule on a paused edit and a reviewed start", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const paused = { ...monthly, enabled: false };
        const { world } = await managedWorld([paused]);
        const edited = { ...paused, title: "Next" };
        await world.deliver(path, threadFormBody(paused, { title: "Next" }));

        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([edited]);

        await confirmStart(world, path, threadFormBody(edited, { then: ["save-resume"] }));

        await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([{ ...edited, enabled: true }]);
    });
});
