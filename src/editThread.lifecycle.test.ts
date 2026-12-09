import { describe, expect, it, vi } from "vitest";
import { silenceConsole } from "../tests/support/silenceConsole.js";
import { REGULAR_MT, threadsWorld, WC_01 } from "../tests/support/threadsWorld.js";
import type { configurationPorts, rotationPorts } from "./composition.js";
import type * as Composition from "./composition.js";
import { fingerprint } from "./configuration/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import { onThreadForm } from "./editThread.js";
import type { ThreadFormEvent } from "./editThread.js";
import { settingsFieldFingerprints } from "./threadMerge.js";
import { threadToken } from "./threadTokens.js";

vi.mock(import("./composition.js"), (): Partial<typeof Composition> => ({
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// The thread form's saves and the lifecycle: what Then does not change stays as stored.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SUNSET_MT: ThreadConfig = { ...REGULAR_MT, sunset: true };

/** `config`'s thread form as submitted unchanged, but for `fields`. */
function submittedFor(config: ThreadConfig, fields: Partial<ThreadFormEvent>): ThreadFormEvent {
    return {
        thread: threadToken(fingerprint(config), config.name, settingsFieldFingerprints(config)),
        title: config.title,
        frequency: "sundays",
        postTime: "16:00",
        maxComments: 500,
        ageLimit: undefined,
        pin: "1",
        lockOnRefresh: false,
        then: "save",
        ...fields,
    };
}

describe("onThreadForm and the lifecycle", (): void => {
    it("keeps a thread's sunset when its settings are saved", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = threadsWorld({ configuration: { storedConfigs: [SUNSET_MT, WC_01] } });

        await onThreadForm(submittedFor(SUNSET_MT, { title: "New title" }), world.context);

        expect(world.configuration.storedConfigs()?.[0]).toStrictEqual({ ...SUNSET_MT, title: "New title" });
    });
});
