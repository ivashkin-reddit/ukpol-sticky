import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { freezeDate } from "../../tests/support/fakeClock.js";
import { createFakeDevvitContext } from "../../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import type { ThreadsContext } from "../composition/index.js";
import { bindThreads, threadForms } from "../composition/index.js";
import type { DevvitContext } from "../composition/ports.js";
import type * as AddThread from "../ui/threads/creation/addThread.js";
import { onAddForm } from "../ui/threads/creation/addThread.js";
import { onLivePostTextForm } from "../ui/threads/editing/editLivePostText.js";
import type * as EditLivePostText from "../ui/threads/editing/editLivePostText.js";
import { onTextForm } from "../ui/threads/editing/editTexts.js";
import type * as EditTexts from "../ui/threads/editing/editTexts.js";
import { onThreadForm } from "../ui/threads/editing/editThread.js";
import type * as EditThread from "../ui/threads/editing/editThread.js";
import { onImportForm, onImportSummaryForm } from "../ui/threads/imports/importThreads.js";
import type * as ImportThreads from "../ui/threads/imports/importThreads.js";
import { onDeleteForm } from "../ui/threads/lifecycle/deleteThread.js";
import type * as DeleteThread from "../ui/threads/lifecycle/deleteThread.js";
import type * as EndNow from "../ui/threads/lifecycle/endNow.js";
import { onEndNowForm } from "../ui/threads/lifecycle/endNow.js";
import { onRotateNowForm } from "../ui/threads/lifecycle/rotateNow.js";
import type * as RotateNow from "../ui/threads/lifecycle/rotateNow.js";
import { onThreadsForm, onThreadsMenu } from "../ui/threads/threads.js";
import type * as Threads from "../ui/threads/threads.js";
import { createApp } from "./app.js";

vi.mock(import("../composition/index.js"), { spy: true });

// The routes for the threads menu and its forms.

vi.mock(import("../ui/threads/threads.js"), (): Partial<typeof Threads> => ({
    onThreadsForm: vi.fn<typeof onThreadsForm>(),
    onThreadsMenu: vi.fn<typeof onThreadsMenu>(),
}));
vi.mock(import("../ui/threads/editing/editThread.js"), (): Partial<typeof EditThread> => ({
    onThreadForm: vi.fn<typeof onThreadForm>(),
}));
vi.mock(import("../ui/threads/editing/editTexts.js"), (): Partial<typeof EditTexts> => ({
    onTextForm: vi.fn<typeof onTextForm>(),
}));
vi.mock(import("../ui/threads/editing/editLivePostText.js"), (): Partial<typeof EditLivePostText> => ({
    onLivePostTextForm: vi.fn<typeof onLivePostTextForm>(),
}));
vi.mock(import("../ui/threads/lifecycle/deleteThread.js"), (): Partial<typeof DeleteThread> => ({
    onDeleteForm: vi.fn<typeof onDeleteForm>(),
}));
vi.mock(import("../ui/threads/creation/addThread.js"), (): Partial<typeof AddThread> => ({
    onAddForm: vi.fn<typeof onAddForm>(),
}));
vi.mock(import("../ui/threads/lifecycle/endNow.js"), (): Partial<typeof EndNow> => ({
    onEndNowForm: vi.fn<typeof onEndNowForm>(),
}));
vi.mock(import("../ui/threads/lifecycle/rotateNow.js"), (): Partial<typeof RotateNow> => ({
    onRotateNowForm: vi.fn<typeof onRotateNowForm>(),
}));
vi.mock(import("../ui/threads/imports/importThreads.js"), (): Partial<typeof ImportThreads> => ({
    onImportForm: vi.fn<typeof onImportForm>(),
    onImportSummaryForm: vi.fn<typeof onImportSummaryForm>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const SAVE_FAILURE = "Sticky Manager could not save that change. Try again shortly.";
const THREADS_FAILURE = "Sticky Manager could not open its threads. Try again shortly.";
const IMPORT_FAILURE = "Sticky Manager could not import those thread configs. Try again shortly.";
const TOKEN = "0123456789abcdef:regular-mt";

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

/** A UI route's handler, as far as these tests drive it. */
type UiHandler = Mock<(event: never, context: ThreadsContext) => Promise<UiResponse>>;

interface ThreadRouteCase {
    readonly scope: keyof typeof threadForms;
    readonly path: string;
    readonly name: string;
    readonly body: Readonly<Record<string, unknown>>;
    /** What the route passes its handler: the body, narrowed to the fields the handler reads. */
    readonly event: unknown;
    readonly handler: () => UiHandler;
    /** The fixed toast a failure of the route answers. */
    readonly failureToast: string;
}

function boundThreads(): ThreadsContext {
    const [result] = vi.mocked(bindThreads).mock.results;
    if (result?.type !== "return") {
        throw new Error("Missing request scope");
    }
    return result.value;
}
const THREAD_ROUTE_CASES: readonly ThreadRouteCase[] = [
    {
        path: "/internal/menu/threads",
        name: "Threads menu",
        body: { location: "subreddit", targetId: "t5_testsub" },
        event: { location: "subreddit", targetId: "t5_testsub" },
        scope: "menu",
        handler: (): UiHandler => vi.mocked(onThreadsMenu),
        failureToast: THREADS_FAILURE,
    },
    {
        path: "/internal/forms/threads",
        name: "Threads form",
        body: { threads: "anything a client sends", open: ["thread:regular-mt"] },
        event: { open: "thread:regular-mt" },
        scope: "manage",
        handler: (): UiHandler => vi.mocked(onThreadsForm),
        failureToast: THREADS_FAILURE,
    },
    {
        path: "/internal/forms/thread",
        name: "Thread form",
        body: {
            thread: [TOKEN],
            title: "Weekly",
            frequency: ["sundays"],
            postTime: "16:00",
            maxComments: 500,
            pin: ["1"],
            lockOnRefresh: true,
            then: ["save"],
        },
        event: {
            thread: TOKEN,
            title: "Weekly",
            frequency: "sundays",
            postTime: "16:00",
            maxComments: 500,
            ageLimit: undefined,
            pin: "1",
            lockOnRefresh: true,
            then: "save",
        },
        scope: "edit",
        handler: (): UiHandler => vi.mocked(onThreadForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/thread-text",
        name: "Text form",
        body: { thread: [TOKEN], body: "Body", ownText: ["keep"] },
        event: { thread: TOKEN, body: "Body", endNote: undefined, finalNote: undefined, ownText: "keep" },
        scope: "text",
        handler: (): UiHandler => vi.mocked(onTextForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/live-post-text",
        name: "Live post text form",
        body: { livePost: ["0123456789abcdef:t3_live:regular-mt"], text: "Own text" },
        event: { livePost: "0123456789abcdef:t3_live:regular-mt", text: "Own text" },
        scope: "ownText",
        handler: (): UiHandler => vi.mocked(onLivePostTextForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/delete-thread",
        name: "Delete form",
        body: { thread: [TOKEN], confirm: ["delete"] },
        event: { thread: TOKEN, confirm: "delete" },
        scope: "deletion",
        handler: (): UiHandler => vi.mocked(onDeleteForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/end-now",
        name: "End now form",
        body: { thread: [TOKEN], finalNote: "Thanks.", confirm: ["end"] },
        event: { thread: TOKEN, finalNote: "Thanks.", confirm: "end" },
        scope: "end",
        handler: (): UiHandler => vi.mocked(onEndNowForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/rotate-now",
        name: "Rotate now form",
        body: { livePost: ["0123456789abcdef:t3_live:regular-mt"], confirm: ["rotate"] },
        event: { livePost: "0123456789abcdef:t3_live:regular-mt", confirm: "rotate" },
        scope: "rotate",
        handler: (): UiHandler => vi.mocked(onRotateNowForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/add-thread",
        name: "Add form",
        body: {
            name: "wc-12",
            title: "T",
            frequency: ["comment-cap"],
            maxComments: 5,
            pin: ["none"],
            lockOnRefresh: false,
            body: "B",
            start: ["paused"],
        },
        event: {
            name: "wc-12",
            title: "T",
            frequency: "comment-cap",
            postTime: undefined,
            maxComments: 5,
            ageLimit: undefined,
            pin: "none",
            lockOnRefresh: false,
            body: "B",
            endNote: undefined,
            finalNote: undefined,
            start: "paused",
        },
        scope: "add",
        handler: (): UiHandler => vi.mocked(onAddForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/import",
        name: "Import form",
        body: { source: ["paste"], yaml: "- name: a" },
        event: { source: "paste", yaml: "- name: a" },
        scope: "imports",
        handler: (): UiHandler => vi.mocked(onImportForm),
        failureToast: IMPORT_FAILURE,
    },
    {
        path: "/internal/forms/import-summary",
        name: "Import summary form",
        body: { summaryOf: ["token"], changes: "anything a client sends", next: ["replace"] },
        event: { summaryOf: "token", yaml: undefined, next: "replace" },
        scope: "imports",
        handler: (): UiHandler => vi.mocked(onImportSummaryForm),
        failureToast: IMPORT_FAILURE,
    },
];

describe("the threads routes", (): void => {
    it.for(THREAD_ROUTE_CASES)(
        "answers $path with what its handler answers, run with its event and the request's context, and logs the run",
        TEST_OPTIONS,
        async (routeCase: ThreadRouteCase): Promise<void> => {
            expect.assertions(4);

            freezeDate("2026-11-15T10:00:00Z");
            const logSpy = silenceConsole("log");
            routeCase.handler().mockResolvedValue({ showToast: "shown" });
            const { context } = createFakeDevvitContext();

            const reply = await post(context, routeCase.path, JSON.stringify(routeCase.body));

            expect(reply).toStrictEqual({ status: 200, body: { showToast: "shown" } });
            expect(bindThreads).toHaveBeenCalledExactlyOnceWith(context);
            expect(routeCase.handler().mock.calls).toStrictEqual([
                [routeCase.event, threadForms[routeCase.scope](boundThreads())],
            ]);
            expect(logSpy.mock.calls).toStrictEqual([[`${routeCase.name} finished in 0 ms.`]]);
        },
    );

    it.for(THREAD_ROUTE_CASES)(
        "answers a failure of $path with a fixed message and no detail, after logging it",
        TEST_OPTIONS,
        async (routeCase: ThreadRouteCase): Promise<void> => {
            expect.assertions(2);

            freezeDate("2026-11-15T10:00:00Z");
            const errorSpy = silenceConsole("error");
            const failure = new Error("Reddit is down");
            routeCase.handler().mockRejectedValue(failure);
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
});
