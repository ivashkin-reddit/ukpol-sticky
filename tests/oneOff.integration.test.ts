import { describe, expect } from "vitest";
import type { ThreadConfig } from "../src/configuration/index.js";
import { it as devvitIt } from "./support/devvitTest.js";
import {
    managedWorld,
    MANAGED_REGULAR_MT as REGULAR_MT,
    refreshJobsFor,
    storedThread as stored,
    threadFormBody,
} from "./support/harnessManagement.js";
import { confirmStart } from "./support/preview.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// One-off threads through the add and thread forms on Devvit's harness, submitted as Reddit's client submits them: a
// number field left empty arrives as 0.

type Limits = Readonly<{ maxComments: number; ageLimit: number }>;

/** An add form's submission for a running one-off thread named `name`, with `limits` as Reddit's client sends them. */
function addOneOffBody(name: string, limits: Limits): Readonly<Record<string, unknown>> {
    return {
        name,
        title: "Rehearsal",
        frequency: ["one-off"],
        ...limits,
        pin: ["none"],
        lockOnRefresh: false,
        body: "Body",
        finalNote: "Thanks, all.",
        start: ["running"],
    };
}

const ADDED = { enabled: true, title: "Rehearsal", frequency: "one-off", body: "Body", finalNote: "Thanks, all." };

describe("one-off threads through the forms on the harness", (): void => {
    devvitIt(
        "adds a one-off thread with its comment cap, or its age limit, left empty",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { world } = await managedWorld([REGULAR_MT]);

            await confirmStart(
                world,
                "/internal/forms/add-thread",
                addOneOffBody("by-age", { maxComments: 0, ageLimit: 1 }),
            );
            await confirmStart(
                world,
                "/internal/forms/add-thread",
                addOneOffBody("by-cap", { maxComments: 2, ageLimit: 0 }),
            );

            await expect(stored(world.context, "by-age")).resolves.toStrictEqual({
                name: "by-age",
                ...ADDED,
                ageLimit: 1,
            });
            await expect(stored(world.context, "by-cap")).resolves.toStrictEqual({
                name: "by-cap",
                ...ADDED,
                maxComments: 2,
            });
        },
    );

    devvitIt(
        "adds a one-off thread with both limits, and its first refresh schedules its ending at its age limit",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const { world } = await managedWorld([REGULAR_MT]);

            await confirmStart(
                world,
                "/internal/forms/add-thread",
                addOneOffBody("both", { maxComments: 2, ageLimit: 1 }),
            );
            await world.deliver("/internal/jobs/refresh", { name: "RefreshStickyPosts", data: { configName: "both" } });
            const [refresh, ...others] = await refreshJobsFor("both");

            await expect(stored(world.context, "both")).resolves.toStrictEqual({
                name: "both",
                ...ADDED,
                maxComments: 2,
                ageLimit: 1,
            });
            expect(others).toStrictEqual([]);
            // The live post was published at the frozen 10:00, so its age limit of an hour passes at 11:00; a refresh
            // runs five seconds after the time it is for.
            expect(refresh !== undefined && "runAt" in refresh ? refresh.runAt : undefined).toStrictEqual(
                new Date("2026-11-15T11:00:05Z"),
            );
        },
    );

    devvitIt("saves a one-off thread's settings when it has no comment cap", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const oneOff: ThreadConfig = {
            name: "by-age",
            enabled: true,
            title: "Rehearsal",
            frequency: "one-off",
            ageLimit: 4,
            body: "Body",
        };
        const { world } = await managedWorld([REGULAR_MT, oneOff]);

        await world.deliver("/internal/forms/thread", threadFormBody(oneOff, { title: "Renamed" }));

        await expect(stored(world.context, "by-age")).resolves.toStrictEqual({ ...oneOff, title: "Renamed" });
    });
});
