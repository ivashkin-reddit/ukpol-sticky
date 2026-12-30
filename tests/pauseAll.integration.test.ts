import { describe, expect } from "vitest";
import { configurationPorts, rotationPorts } from "../src/composition/ports.js";
import { it as devvitIt } from "./support/devvitTest.js";
import {
    managedWorld,
    MANAGED_REGULAR_MT as config,
    readChanges,
    readStoredThreadConfigs,
} from "./support/harnessManagement.js";

const route = "/internal/forms/threads";
const other = { ...config, name: "second", slot: 2 };

describe("pause all", (): void => {
    devvitIt(
        "requires an up-to-date list, stops once and leaves live posts alone",
        { timeout: 5000 },
        async (): Promise<void> => {
            expect.assertions(5);

            const { world, postId } = await managedWorld([config, other]);
            const { listFingerprint } = await configurationPorts(world.context).threadConfigStore.read();
            const preview = await world.deliver(route, { open: ["action:pauseAll"] });

            expect(preview.body).toHaveProperty(["showForm", "form", "acceptLabel"], "Pause all");

            await world.deliver(route, { open: ["pause:stale"], decision: ["pause"] });

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([config, other]);

            await world.deliverTwice(route, { open: [`pause:${listFingerprint}`], decision: ["pause"] });

            await expect(readStoredThreadConfigs(world.context)).resolves.toStrictEqual([
                { ...config, enabled: false },
                { ...other, enabled: false },
            ]);
            await expect(readChanges(world.context, "replace")).resolves.toHaveLength(1);
            await expect(rotationPorts(world.context).livePosts.get(config.name)).resolves.toBe(postId);
        },
    );
});
