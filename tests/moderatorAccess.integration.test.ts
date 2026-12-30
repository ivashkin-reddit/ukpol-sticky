import { describe, expect, vi } from "vitest";
import type { ModeratorEntry } from "../src/access/adapters/redditModerators.js";
import { configurationPorts, rotationPorts } from "../src/composition/ports.js";
import { listBackupJobs, listRefreshJobs } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import {
    managedWorld,
    MANAGED_REGULAR_MT as config,
    readChanges,
    readStoredThreadConfigs,
} from "./support/harnessManagement.js";
import { silenceConsole } from "./support/silenceConsole.js";

const OPTIONS = { timeout: 5000 };
const MENU = { location: "subreddit", targetId: "t5_testsub" };
const FORM = "/internal/forms/threads";
const REFUSED = {
    showToast: "Managing threads with Sticky Manager needs the Everything or Posts moderator permission.",
};

// Reddit returns a new moderator listing for each request. Losing Posts does not remove a moderator.
function listing(permissions: readonly string[]): Readonly<{ all: () => Promise<readonly ModeratorEntry[]> }> {
    return {
        all: async (): Promise<readonly ModeratorEntry[]> =>
            await Promise.resolve([
                {
                    id: "t2_mod_user",
                    username: "mod_user",
                    moderatorInfo: { modPermissions: permissions },
                },
            ]),
    };
}

describe("moderator permissions at the request boundary", (): void => {
    devvitIt.for<readonly [string, readonly string[]]>([
        ["no permissions", []],
        ["wiki access", ["wiki"]],
    ])("allows reading but refuses changes with %s", OPTIONS, async ([, permissions]): Promise<void> => {
        expect.assertions(5);

        const { world, postId } = await managedWorld([config]);
        silenceConsole("warn");
        vi.spyOn(world.context.reddit, "getModerators").mockReturnValue(listing(permissions));
        const status = await world.deliver("/internal/menu/status", MENU);
        const help = await world.deliver("/internal/menu/help", MENU);
        const management = await world.deliver("/internal/menu/threads", MENU);
        const pin = await world.deliver("/internal/menu/pin", { location: "post", targetId: postId });
        const preview = await world.deliver("/internal/forms/import", { source: ["paste"], yaml: "name: example" });

        expect(status.body).toHaveProperty(["showForm", "name"], "statusForm");
        expect(help.body).toHaveProperty(["showForm", "name"], "helpForm");
        expect(management.body).toStrictEqual(REFUSED);
        expect(pin.body).toStrictEqual({
            showToast: "Pinning with Sticky Manager needs the Everything or Posts moderator permission.",
        });
        expect(preview.body).toStrictEqual(REFUSED);
    });

    devvitIt(
        "rechecks Posts on a valid Pause all confirmation after the moderator loses it",
        OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([config]);
            silenceConsole("warn");
            const moderators = vi.spyOn(world.context.reddit, "getModerators").mockReturnValue(listing(["posts"]));
            const { listFingerprint } = await configurationPorts(world.context).threadConfigStore.read();
            const open = [`pause:${listFingerprint}`];
            const preview = await world.deliver(FORM, { open: ["action:pauseAll"] });

            expect(preview.body).toHaveProperty(["showForm", "form", "fields", 0, "defaultValue"], open);

            moderators.mockReturnValue(listing([]));
            const answer = { open, decision: ["pause"] };

            await expect(world.deliver(FORM, answer)).resolves.toStrictEqual({ status: 200, body: REFUSED });
            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([config]);
            expect({
                live: await rotationPorts(world.context).livePosts.get(config.name),
                changes: await readChanges(world.context, "replace"),
                jobs: await listRefreshJobs(),
                backups: await listBackupJobs(),
            }).toStrictEqual({ live: postId, changes: [], jobs: [], backups: [] });

            // Same user, same list and token. Only the current permissions have changed.
            moderators.mockReturnValue(listing(["posts"]));
            await world.deliver(FORM, answer);

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([
                { ...config, enabled: false },
            ]);
        },
    );
});
