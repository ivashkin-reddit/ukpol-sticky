import { redis } from "@devvit/web/server";
import { describe, expect, it } from "vitest";
import { configurationPorts, rotationPorts } from "../src/composition/index.js";
import { readThreadConfigsText } from "../src/configuration/index.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { createHarnessWorld } from "./support/harnessWorld.js";

// What earlier releases stored, read by this one (INVARIANTS.md, "Stored data stays readable across releases"). Each
// fixture is frozen as that release wrote it, and is never updated to today's format: a change that cannot read one
// needs the migration that rewrites it, or a reader that upgrades it.

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

/**
 * The thread configs as 1.0.3 (production's release before 2.0.0) stored them, unchanged in shape since 1.0.0: the
 * config page's YAML documents as parsed, under the Redis key "Configuration". A key left empty in YAML is null, and
 * `sticky` pins without a slot, which 1.0.3 did not have. 1.0.3 refused an empty `frequency`, as its enum left out
 * null, so it never stored one.
 */
const STORED_BY_1_0_3: readonly unknown[] = [
    {
        name: "world-megathread",
        enabled: true,
        title: "World Megathread for {{date dd/MM/yyyy}}",
        frequency: "daily",
        postTime: "01:00",
        sticky: true,
        maxComments: 200,
        body: "World news.\n",
        endNote: "Continued in the new megathread.\n",
        lockOnRefresh: true,
    },
    {
        name: "regular-mt",
        enabled: true,
        title: "Weekly megathread",
        frequency: "sundays",
        postTime: "16:00",
        maxComments: 500,
        body: "Body",
    },
    {
        name: "wc-01",
        enabled: false,
        title: "World Cup",
        postTime: null,
        sticky: null,
        maxComments: 2000,
        body: "Match thread.",
        endNote: null,
        lockOnRefresh: null,
    },
];

/** The backup page as 2.0.0 writes it: a running thread with a sunset, a paused, a one-off and an ended one. */
const BACKUP_BY_2_0_0 = [
    "# Sticky Manager's backup of its thread configs.",
    "# Saved 2026-12-09 05:00 UTC by u/mod_user: ended old.",
    "# Sticky Manager rewrites this page after every change, so edits here are lost.",
    "# Change threads in the subreddit's mod menu: Sticky Manager threads.",
    "# To restore this revision or an earlier one, use Import there.",
    "---",
    "name: regular-mt",
    "enabled: true",
    "sunset: true",
    "title: Weekly megathread {{date d MMMM yyyy}}",
    "frequency: sundays",
    "postTime: 16:00",
    "sticky: true",
    "slot: 1",
    "maxComments: 500",
    "lockOnRefresh: true",
    "endNote: Continued in {{new post}}.",
    "finalNote: That's all, thanks.",
    "body: |-",
    "  Discuss the week's news here.",
    "",
    "  Be civil.",
    "---",
    "name: wc-01",
    "enabled: false",
    "title: World Cup",
    "sticky: true",
    "maxComments: 2000",
    "body: Match thread.",
    "---",
    "name: launch",
    "enabled: true",
    "title: Launch day",
    "frequency: one-off",
    "ageLimit: 48",
    "maxComments: 3000",
    "finalNote: Launch day is over.",
    "body: Launch day thread.",
    "---",
    "name: old",
    "enabled: false",
    "ended: true",
    "title: Daily thread",
    "frequency: daily",
    "postTime: 08:00",
    "maxComments: 1000",
    "body: Daily.",
    "# End of the backup.",
    "",
].join("\n");

describe("data an earlier release stored", (): void => {
    devvitIt(
        "reads the thread configs 1.0.3 stored, for configuration and rotation alike",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const world = createHarnessWorld(undefined);
            await redis.set("Configuration", JSON.stringify(STORED_BY_1_0_3));

            await expect(configurationPorts(world.context).threadConfigStore.read()).resolves.toHaveProperty("list", {
                kind: "readable",
                configs: STORED_BY_1_0_3,
            });
            await expect(rotationPorts(world.context).threadConfigs()).resolves.toStrictEqual(STORED_BY_1_0_3);
        },
    );

    it("reads a backup page as 2.0.0 writes it, as Import does", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readThreadConfigsText(BACKUP_BY_2_0_0)).toStrictEqual({
            kind: "valid",
            configs: [
                {
                    name: "regular-mt",
                    enabled: true,
                    sunset: true,
                    title: "Weekly megathread {{date d MMMM yyyy}}",
                    frequency: "sundays",
                    postTime: "16:00",
                    sticky: true,
                    slot: 1,
                    maxComments: 500,
                    lockOnRefresh: true,
                    endNote: "Continued in {{new post}}.",
                    finalNote: "That's all, thanks.",
                    body: "Discuss the week's news here.\n\nBe civil.",
                },
                {
                    name: "wc-01",
                    enabled: false,
                    title: "World Cup",
                    sticky: true,
                    maxComments: 2000,
                    body: "Match thread.",
                },
                {
                    name: "launch",
                    enabled: true,
                    title: "Launch day",
                    frequency: "one-off",
                    ageLimit: 48,
                    maxComments: 3000,
                    finalNote: "Launch day is over.",
                    body: "Launch day thread.",
                },
                {
                    name: "old",
                    enabled: false,
                    ended: true,
                    title: "Daily thread",
                    frequency: "daily",
                    postTime: "08:00",
                    maxComments: 1000,
                    body: "Daily.",
                },
            ],
        });
    });
});
