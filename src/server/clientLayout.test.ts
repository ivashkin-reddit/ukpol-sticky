import type { Form, UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import { shownText } from "../ui/shared/shownText.js";
import { clientOf, layOutForClient } from "./clientLayout.js";
import type { Client } from "./clientLayout.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const IOS = "Reddit;iOS;2026.46.0.676861";
const ANDROID = "Reddit;Android;2026.49.0.2649050";
const WEB = "Reddit;Shreddit;not-provided";
/** The most of an unrecognised header a warning quotes. */
const MAX_QUOTED = 100;

const HELP_FORM: Form = {
    title: "Sticky Manager help",
    description: "Choose a topic, then Show.",
    fields: [shownText("topicText", "Getting started", "First.\n\nSecond.")],
    acceptLabel: "Show",
    cancelLabel: "Close",
};
const SHOW_HELP: UiResponse = { showForm: { name: "helpForm", form: HELP_FORM } };
const TOAST: UiResponse = { showToast: "Saved." };

describe(clientOf, (): void => {
    it.for<readonly [string | undefined, Client]>([
        [IOS, "app"],
        [ANDROID, "app"],
        [WEB, "web"],
        [undefined, "unrecognised"],
        ["curl/8.5.0", "unrecognised"],
        ["reddit;ios;2026.46.0", "unrecognised"],
        ["Reddit;iOS", "unrecognised"],
        ["Mozilla/5.0 Reddit;iOS;2026.46.0", "unrecognised"],
    ])("takes %j for %s", TEST_OPTIONS, ([userAgent, client]): void => {
        expect.assertions(1);

        expect(clientOf(userAgent)).toBe(client);
    });
});

describe(layOutForClient, (): void => {
    it.for([IOS, ANDROID])(
        "moves read-only text into the description for %s",
        TEST_OPTIONS,
        (userAgent: string): void => {
            expect.assertions(1);

            expect(layOutForClient(SHOW_HELP, userAgent, "Help menu")).toStrictEqual({
                showForm: {
                    name: "helpForm",
                    form: {
                        title: "Sticky Manager help",
                        description: "Choose a topic, then Show.\n\nGetting started:\nFirst.\n\nSecond.",
                        fields: [],
                        acceptLabel: "Show",
                        cancelLabel: "Close",
                    },
                },
            });
        },
    );

    it("sends the web the form as built", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const warn = vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);

        expect(layOutForClient(SHOW_HELP, WEB, "Help menu")).toBe(SHOW_HELP);
        expect(warn.mock.calls).toStrictEqual([]);
    });

    it.for<readonly [string | undefined, string]>([
        [undefined, '"none"'],
        ["curl/8.5.0", '"curl/8.5.0"'],
        ["x".repeat(MAX_QUOTED + 1), JSON.stringify("x".repeat(MAX_QUOTED))],
    ])("sends an unrecognised client (%j) the web layout, and warns", TEST_OPTIONS, ([userAgent, quoted]): void => {
        expect.assertions(2);

        const warn = vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);

        expect(layOutForClient(SHOW_HELP, userAgent, "Help menu")).toBe(SHOW_HELP);
        expect(warn.mock.calls).toStrictEqual([
            [`Help menu showed a form to an unrecognised client, ${quoted}, in the web layout.`],
        ]);
    });

    it.for([IOS, "curl/8.5.0"])(
        "passes a response that shows no form through, for %s",
        TEST_OPTIONS,
        (userAgent: string): void => {
            expect.assertions(2);

            const warn = vi.spyOn(console, "warn").mockImplementation((): undefined => undefined);

            expect(layOutForClient(TOAST, userAgent, "Thread form")).toBe(TOAST);
            expect(warn.mock.calls).toStrictEqual([]);
        },
    );
});
