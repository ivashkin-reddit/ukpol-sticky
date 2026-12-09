import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { freezeDate } from "../../tests/support/fakeClock.js";
import { createFakeDevvitContext } from "../../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import { onAddForm } from "../addThread.js";
import type * as AddThread from "../addThread.js";
import type { DevvitContext } from "../composition.js";
import { onDeleteForm } from "../deleteThread.js";
import type * as DeleteThread from "../deleteThread.js";
import { onLivePostTextForm } from "../editLivePostText.js";
import type * as EditLivePostText from "../editLivePostText.js";
import { onTextForm } from "../editTexts.js";
import type * as EditTexts from "../editTexts.js";
import { onThreadForm } from "../editThread.js";
import type * as EditThread from "../editThread.js";
import { onEndNowForm } from "../endNow.js";
import type * as EndNow from "../endNow.js";
import { onImportForm, onImportSummaryForm } from "../importThreads.js";
import type * as ImportThreads from "../importThreads.js";
import { onRotateNowForm } from "../rotateNow.js";
import type * as RotateNow from "../rotateNow.js";
import { onThreadsForm, onThreadsMenu } from "../threads.js";
import type * as Threads from "../threads.js";
import { createApp } from "./app.js";

// The routes for the threads menu and its forms.

vi.mock(import("../threads.js"), (): Partial<typeof Threads> => ({
    onThreadsForm: vi.fn<typeof onThreadsForm>(),
    onThreadsMenu: vi.fn<typeof onThreadsMenu>(),
}));
vi.mock(import("../editThread.js"), (): Partial<typeof EditThread> => ({ onThreadForm: vi.fn<typeof onThreadForm>() }));
vi.mock(import("../editTexts.js"), (): Partial<typeof EditTexts> => ({ onTextForm: vi.fn<typeof onTextForm>() }));
vi.mock(import("../editLivePostText.js"), (): Partial<typeof EditLivePostText> => ({
    onLivePostTextForm: vi.fn<typeof onLivePostTextForm>(),
}));
vi.mock(import("../deleteThread.js"), (): Partial<typeof DeleteThread> => ({
    onDeleteForm: vi.fn<typeof onDeleteForm>(),
}));
vi.mock(import("../addThread.js"), (): Partial<typeof AddThread> => ({ onAddForm: vi.fn<typeof onAddForm>() }));
vi.mock(import("../endNow.js"), (): Partial<typeof EndNow> => ({ onEndNowForm: vi.fn<typeof onEndNowForm>() }));
vi.mock(import("../rotateNow.js"), (): Partial<typeof RotateNow> => ({
    onRotateNowForm: vi.fn<typeof onRotateNowForm>(),
}));
vi.mock(import("../importThreads.js"), (): Partial<typeof ImportThreads> => ({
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
type UiHandler = Mock<(event: never, context: DevvitContext) => Promise<UiResponse>>;

interface ThreadRouteCase {
    readonly path: string;
    readonly name: string;
    readonly body: Readonly<Record<string, unknown>>;
    /** What the route passes its handler: the body, narrowed to the fields the handler reads. */
    readonly event: unknown;
    readonly handler: () => UiHandler;
    /** The fixed toast a failure of the route answers. */
    readonly failureToast: string;
}

const THREAD_ROUTE_CASES: readonly ThreadRouteCase[] = [
    {
        path: "/internal/menu/threads",
        name: "Threads menu",
        body: { location: "subreddit", targetId: "t5_testsub" },
        event: { location: "subreddit", targetId: "t5_testsub" },
        handler: (): UiHandler => vi.mocked(onThreadsMenu),
        failureToast: THREADS_FAILURE,
    },
    {
        path: "/internal/forms/threads",
        name: "Threads form",
        body: { threads: "anything a client sends", open: ["thread:regular-mt"] },
        event: { open: "thread:regular-mt" },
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
        handler: (): UiHandler => vi.mocked(onThreadForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/thread-text",
        name: "Text form",
        body: { thread: [TOKEN], body: "Body", ownText: ["keep"] },
        event: { thread: TOKEN, body: "Body", endNote: undefined, finalNote: undefined, ownText: "keep" },
        handler: (): UiHandler => vi.mocked(onTextForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/live-post-text",
        name: "Live post text form",
        body: { livePost: ["0123456789abcdef:t3_live:regular-mt"], text: "Own text" },
        event: { livePost: "0123456789abcdef:t3_live:regular-mt", text: "Own text" },
        handler: (): UiHandler => vi.mocked(onLivePostTextForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/delete-thread",
        name: "Delete form",
        body: { thread: [TOKEN], confirm: ["delete"] },
        event: { thread: TOKEN, confirm: "delete" },
        handler: (): UiHandler => vi.mocked(onDeleteForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/end-now",
        name: "End now form",
        body: { thread: [TOKEN], finalNote: "Thanks.", confirm: ["end"] },
        event: { thread: TOKEN, finalNote: "Thanks.", confirm: "end" },
        handler: (): UiHandler => vi.mocked(onEndNowForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/rotate-now",
        name: "Rotate now form",
        body: { livePost: ["0123456789abcdef:t3_live:regular-mt"], confirm: ["rotate"] },
        event: { livePost: "0123456789abcdef:t3_live:regular-mt", confirm: "rotate" },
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
        handler: (): UiHandler => vi.mocked(onAddForm),
        failureToast: SAVE_FAILURE,
    },
    {
        path: "/internal/forms/import",
        name: "Import form",
        body: { source: ["paste"], yaml: "- name: a" },
        event: { source: "paste", yaml: "- name: a" },
        handler: (): UiHandler => vi.mocked(onImportForm),
        failureToast: IMPORT_FAILURE,
    },
    {
        path: "/internal/forms/import-summary",
        name: "Import summary form",
        body: { summaryOf: ["token"], changes: "anything a client sends", next: ["replace"] },
        event: { summaryOf: "token", yaml: undefined, next: "replace" },
        handler: (): UiHandler => vi.mocked(onImportSummaryForm),
        failureToast: IMPORT_FAILURE,
    },
];

describe("the threads routes", (): void => {
    it.for(THREAD_ROUTE_CASES)(
        "answers $path with what its handler answers, run with its event and the request's context, and logs the run",
        TEST_OPTIONS,
        async (routeCase: ThreadRouteCase): Promise<void> => {
            expect.assertions(3);

            freezeDate("2026-11-15T10:00:00Z");
            const logSpy = silenceConsole("log");
            routeCase.handler().mockResolvedValue({ showToast: "shown" });
            const { context } = createFakeDevvitContext();

            const reply = await post(context, routeCase.path, JSON.stringify(routeCase.body));

            expect(reply).toStrictEqual({ status: 200, body: { showToast: "shown" } });
            expect(routeCase.handler().mock.calls).toStrictEqual([[routeCase.event, context]]);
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
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(`${routeCase.name} failed after 0 ms:`, failure);
        },
    );
});
