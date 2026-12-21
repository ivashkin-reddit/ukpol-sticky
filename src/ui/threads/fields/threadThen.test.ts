import { describe, expect, it } from "vitest";
import { REGULAR_MT } from "../../../../tests/support/threadsWorld.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { thenChoices } from "./threadThen.js";
import type { Then } from "./threadThen.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ONE_OFF: ThreadConfig = { ...REGULAR_MT, frequency: "one-off", postTime: null, ageLimit: 48 };

describe(thenChoices, (): void => {
    it.for<readonly [string, ThreadConfig, boolean, readonly Then[]]>([
        [
            "a running recurring thread with a live post",
            REGULAR_MT,
            true,
            [
                "save",
                "preview",
                "save-text",
                "save-live-post-text",
                "save-pause",
                "save-sunset",
                "rotate-now",
                "end-now",
                "delete",
            ],
        ],
        [
            "a running thread with no live post yet",
            REGULAR_MT,
            false,
            ["save", "preview", "save-text", "save-pause", "save-sunset", "end-now", "delete"],
        ],
        [
            "a running thread whose sunset is set",
            { ...REGULAR_MT, sunset: true },
            true,
            [
                "save",
                "preview",
                "save-text",
                "save-live-post-text",
                "save-pause",
                "save-cancel-sunset",
                "rotate-now",
                "end-now",
                "delete",
            ],
        ],
        [
            "a paused thread with a live post",
            { ...REGULAR_MT, enabled: false },
            true,
            ["save", "preview", "save-text", "save-live-post-text", "save-resume", "save-sunset", "end-now", "delete"],
        ],
        [
            "a running one-off thread, which has no sunset and is never rotated",
            ONE_OFF,
            true,
            ["save", "preview", "save-text", "save-live-post-text", "save-pause", "end-now", "delete"],
        ],
        [
            "an ended thread",
            { ...REGULAR_MT, enabled: false, ended: true },
            false,
            ["save", "preview", "save-text", "save-start-again", "delete"],
        ],
    ])("offers %s these choices", TEST_OPTIONS, ([, config, hasLivePost, choices]): void => {
        expect.assertions(1);

        expect(thenChoices(config, hasLivePost)).toStrictEqual(choices);
    });
});
