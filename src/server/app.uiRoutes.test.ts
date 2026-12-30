import type { Form } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import { freezeDate } from "../../tests/support/fakeClock.js";
import { createFakeDevvitContext } from "../../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import { bindHelp, bindStatus, bindPin } from "../composition/index.js";
import type { DevvitContext } from "../composition/ports.js";
import { onHelpForm, onHelpMenu } from "../ui/help/help.js";
import type * as Help from "../ui/help/help.js";
import { onPinForm, onPinMenu } from "../ui/pins/pinToSlot.js";
import type * as PinToSlot from "../ui/pins/pinToSlot.js";
import { shownText } from "../ui/shared/shownText.js";
import { onStatusForm, onStatusMenu } from "../ui/status/status.js";
import type * as Status from "../ui/status/status.js";
import { createApp } from "./app.js";
import { USER_AGENT_HEADER } from "./clientLayout.js";

vi.mock(import("../composition/index.js"), { spy: true });

// The routes for moderators' actions in Reddit's UI: the status's, help's and Pin to slot's menu items and forms.

vi.mock(import("../ui/help/help.js"), (): Partial<typeof Help> => ({
    onHelpForm: vi.fn<typeof onHelpForm>(),
    onHelpMenu: vi.fn<typeof onHelpMenu>(),
}));

vi.mock(import("../ui/pins/pinToSlot.js"), (): Partial<typeof PinToSlot> => ({
    onPinForm: vi.fn<typeof onPinForm>(),
    onPinMenu: vi.fn<typeof onPinMenu>(),
}));

vi.mock(import("../ui/status/status.js"), (): Partial<typeof Status> => ({
    onStatusForm: vi.fn<typeof onStatusForm>(),
    onStatusMenu: vi.fn<typeof onStatusMenu>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const HELP_DESCRIPTION = "Choose a topic, then Show.";
/** A form with read-only text, as a handler answers with one. */
const HELP_FORM: Form = {
    description: HELP_DESCRIPTION,
    fields: [shownText("topicText", "Getting started", "First.")],
};

interface Reply {
    readonly status: number;
    readonly body: unknown;
}

/** Posts `body` to `path` on an app serving the routes with `context`. */
async function post(context: DevvitContext, path: string, body: string): Promise<Reply> {
    const response = await createApp((): DevvitContext => context).request(path, { method: "POST", body });
    const responseBody: unknown = await response.json();
    return { status: response.status, body: responseBody };
}

interface UiRouteCase {
    readonly path: string;
    readonly name: string;
    readonly body: Readonly<Record<string, unknown>>;
    /** What the route passes its handler: the body, narrowed where the handler reads fields. */
    readonly event: unknown;
    /** Makes the route's handler answer with a toast saying `text`. */
    readonly answer: (text: string) => void;
    readonly fail: (failure: Readonly<Error>) => void;
    /** The fixed toast a failure of the route answers. */
    readonly failureToast: string;
    readonly binder: typeof bindHelp | typeof bindStatus | typeof bindPin;
    readonly handlerCalls: () => readonly unknown[];
}

const UI_ROUTE_CASES: readonly UiRouteCase[] = [
    {
        path: "/internal/menu/status",
        name: "Status menu",
        body: { location: "subreddit", targetId: "t5_testsub" },
        event: { location: "subreddit", targetId: "t5_testsub" },
        answer: (text: string): void => {
            vi.mocked(onStatusMenu).mockResolvedValue({ showToast: text });
        },
        fail: (failure: Readonly<Error>): void => {
            vi.mocked(onStatusMenu).mockRejectedValue(failure);
        },
        failureToast: "Sticky Manager could not show its status. Try again shortly.",
        binder: bindStatus,
        handlerCalls: (): readonly unknown[] => vi.mocked(onStatusMenu).mock.calls,
    },
    {
        path: "/internal/forms/status",
        name: "Status form",
        body: { "threadConfig": ["daily-thread"], "thread-1-live-post": "anything a client sends" },
        event: { configName: "daily-thread" },
        answer: (text: string): void => {
            vi.mocked(onStatusForm).mockResolvedValue({ showToast: text });
        },
        fail: (failure: Readonly<Error>): void => {
            vi.mocked(onStatusForm).mockRejectedValue(failure);
        },
        failureToast: "Sticky Manager could not show its status. Try again shortly.",
        binder: bindStatus,
        handlerCalls: (): readonly unknown[] => vi.mocked(onStatusForm).mock.calls,
    },
    {
        path: "/internal/menu/help",
        name: "Help menu",
        body: { location: "subreddit", targetId: "t5_testsub" },
        event: { location: "subreddit", targetId: "t5_testsub" },
        answer: (text: string): void => {
            vi.mocked(onHelpMenu).mockResolvedValue({ showToast: text });
        },
        fail: (failure: Readonly<Error>): void => {
            vi.mocked(onHelpMenu).mockRejectedValue(failure);
        },
        failureToast: "Sticky Manager could not show its help. Try again shortly.",
        binder: bindHelp,
        handlerCalls: (): readonly unknown[] => vi.mocked(onHelpMenu).mock.calls,
    },
    {
        path: "/internal/forms/help",
        name: "Help form",
        body: { topic: ["pins"], topicText: "anything a client sends" },
        event: { topic: "pins" },
        answer: (text: string): void => {
            vi.mocked(onHelpForm).mockResolvedValue({ showToast: text });
        },
        fail: (failure: Readonly<Error>): void => {
            vi.mocked(onHelpForm).mockRejectedValue(failure);
        },
        failureToast: "Sticky Manager could not show its help. Try again shortly.",
        binder: bindHelp,
        handlerCalls: (): readonly unknown[] => vi.mocked(onHelpForm).mock.calls,
    },
    {
        path: "/internal/menu/pin",
        name: "Pin menu",
        body: { location: "post", targetId: "t3_abc" },
        event: { postId: "t3_abc" },
        answer: (text: string): void => {
            vi.mocked(onPinMenu).mockResolvedValue({ showToast: text });
        },
        fail: (failure: Readonly<Error>): void => {
            vi.mocked(onPinMenu).mockRejectedValue(failure);
        },
        failureToast: "Sticky Manager could not open Pin to slot. Try again shortly.",
        binder: bindPin,
        handlerCalls: (): readonly unknown[] => vi.mocked(onPinMenu).mock.calls,
    },
    {
        path: "/internal/forms/pin",
        name: "Pin form",
        body: { "post": ["t3_a"], "slot": ["2"], "label": ["event"], "highlights-now": "anything" },
        event: { postId: "t3_a", slot: "2", label: "event", confirmUnpin: undefined },
        answer: (text: string): void => {
            vi.mocked(onPinForm).mockResolvedValue({ showToast: text });
        },
        fail: (failure: Readonly<Error>): void => {
            vi.mocked(onPinForm).mockRejectedValue(failure);
        },
        failureToast: "Sticky Manager could not pin that post. Try again shortly.",
        binder: bindPin,
        handlerCalls: (): readonly unknown[] => vi.mocked(onPinForm).mock.calls,
    },
];

describe("the UI routes", (): void => {
    it.for(UI_ROUTE_CASES)(
        "answers $path with what its handler answers, run with its event and the request's context, and logs the run",
        TEST_OPTIONS,
        async (routeCase: UiRouteCase): Promise<void> => {
            expect.assertions(4);

            freezeDate("2026-04-21T10:00:00Z");
            const logSpy = silenceConsole("log");
            routeCase.answer("shown");
            const { context } = createFakeDevvitContext();

            const reply = await post(context, routeCase.path, JSON.stringify(routeCase.body));

            expect(reply).toStrictEqual({ status: 200, body: { showToast: "shown" } });
            expect(routeCase.binder).toHaveBeenCalledExactlyOnceWith(context);
            expect(routeCase.handlerCalls()).toStrictEqual([
                [routeCase.event, vi.mocked(routeCase.binder).mock.results[0]?.value],
            ]);
            expect(logSpy.mock.calls).toStrictEqual([[`${routeCase.name} finished in 0 ms.`]]);
        },
    );

    it.for(UI_ROUTE_CASES)(
        "answers a failure of $path with a fixed message and no detail, after logging it",
        TEST_OPTIONS,
        async (routeCase: UiRouteCase): Promise<void> => {
            expect.assertions(2);

            freezeDate("2026-04-21T10:00:00Z");
            const errorSpy = silenceConsole("error");
            const failure = new Error("Reddit is down");
            routeCase.fail(failure);
            const { context } = createFakeDevvitContext();

            await expect(post(context, routeCase.path, JSON.stringify(routeCase.body))).resolves.toStrictEqual({
                status: 200,
                body: { showToast: routeCase.failureToast },
            });
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                `${routeCase.name} failed after 0 ms:`,
                "unexpected failure",
            );
        },
    );

    it.for<readonly [string, Form]>([
        ["Reddit;iOS;2026.46.0.676861", { description: `${HELP_DESCRIPTION}\n\nGetting started: First.`, fields: [] }],
        ["Reddit;Shreddit;not-provided", HELP_FORM],
    ])(
        "lays a form out for the client its request names (%s)",
        TEST_OPTIONS,
        async ([userAgent, form]): Promise<void> => {
            expect.assertions(1);

            freezeDate("2026-04-21T10:00:00Z");
            silenceConsole("log");
            vi.mocked(onHelpMenu).mockResolvedValue({ showForm: { name: "helpForm", form: HELP_FORM } });
            const { context } = createFakeDevvitContext();

            const response = await createApp((): DevvitContext => context).request("/internal/menu/help", {
                method: "POST",
                body: JSON.stringify({}),
                headers: { [USER_AGENT_HEADER]: userAgent },
            });
            const body: unknown = await response.json();

            expect(body).toStrictEqual({ showForm: { name: "helpForm", form } });
        },
    );

    it(
        "rejects a status form body that is not a JSON object with HTTP 400, without running the handler",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const { context } = createFakeDevvitContext();

            await expect(post(context, "/internal/forms/status", "[]")).resolves.toStrictEqual({
                status: 400,
                body: { status: "error" },
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "Ignoring a request to /internal/forms/status whose body is not a JSON object.",
            );
            expect(vi.mocked(onStatusForm)).not.toHaveBeenCalled();
        },
    );
});
