import type { Form, UiResponse } from "@devvit/web/shared";
import { describe, expect } from "vitest";
import { GETTING_STARTED, topicText } from "../src/ui/help/helpTopics.js";
import { it as devvitIt } from "./support/devvitTest.js";
import type { FormFieldView, FormView } from "./support/formViews.js";
import { createHarnessWorld, WEB_USER_AGENT } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Each test gets a fresh in-memory Devvit world; five seconds covers that setup on a slow machine.
const TEST_OPTIONS = { timeout: 5000 };

// A form's read-only text through the real routes and composition: the Reddit apps get it in the description, the web
// in boxes (src/server/clientLayout.ts).

const MENU_BODY = { location: "subreddit", targetId: "t5_testsub" };
const IOS = "Reddit;iOS;2026.46.0.676861";
const ANDROID = "Reddit;Android;2026.49.0.2649050";

function isUiResponse(body: unknown): body is UiResponse {
    return typeof body === "object" && body !== null && "showForm" in body;
}

/** The form a route's answer shows. */
function shownForm(body: unknown): Form | undefined {
    const response: UiResponse | undefined = isUiResponse(body) ? body : undefined;
    return response?.showForm?.form;
}

/** Each field's name, a group's fields included, in order. */
function fieldNames(form: FormView | undefined): readonly (string | undefined)[] {
    return (form?.fields ?? []).flatMap((field: FormFieldView): readonly (string | undefined)[] =>
        field.fields === undefined
            ? [field.name]
            : field.fields.map((inner: FormFieldView): string | undefined => inner.name),
    );
}

describe("read-only text on each client, on Devvit's harness", (): void => {
    devvitIt.for([IOS, ANDROID])(
        "gives the help topic in the description to %s",
        TEST_OPTIONS,
        async (userAgent: string): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const world = createHarnessWorld(undefined);

            const { body } = await world.deliver("/internal/menu/help", MENU_BODY, userAgent);

            expect(shownForm(body)?.description).toBe(
                `Choose a topic, then Show.\n\nGetting started:\n${topicText(GETTING_STARTED)}`,
            );
            expect(fieldNames(shownForm(body))).toStrictEqual(["topic"]);
        },
    );

    devvitIt("gives the web the help topic in its box", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("log");
        const world = createHarnessWorld(undefined);

        const { body } = await world.deliver("/internal/menu/help", MENU_BODY, WEB_USER_AGENT);

        expect(shownForm(body)?.description).toBe("Choose a topic, then Show.");
        expect(fieldNames(shownForm(body))).toStrictEqual(["topic", "topicText"]);
    });

    devvitIt.for<readonly [string, readonly string[]]>([
        [IOS, []],
        [WEB_USER_AGENT, ["summary", "refresh-check", "thread-configs", "changes"]],
    ])("lays the status out for %s", TEST_OPTIONS, async ([userAgent, fields]): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = createHarnessWorld(undefined);

        const { body } = await world.deliver("/internal/menu/status", MENU_BODY, userAgent);

        expect(fieldNames(shownForm(body))).toStrictEqual(fields);
    });
});
