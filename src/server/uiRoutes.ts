import type { UiResponse } from "@devvit/web/shared";
import { threadForms, bindStatus, bindHelp, bindPin, bindThreads } from "../composition/index.js";
import type { DevvitContext, ThreadsContext } from "../composition/index.js";
import { onHelpForm, onHelpMenu } from "../ui/help/index.js";
import { onPinForm, onPinMenu } from "../ui/pins/index.js";
import { onStatusForm, onStatusMenu } from "../ui/status/index.js";
import {
    onAddForm,
    onDeleteForm,
    onLivePostTextForm,
    onTextForm,
    onThreadForm,
    onEndNowForm,
    onImportForm,
    onImportSummaryForm,
    onRotateNowForm,
    onThreadsForm,
    onThreadsMenu,
} from "../ui/threads/index.js";
import {
    readAddFormEvent,
    readDeleteFormEvent,
    readEndNowFormEvent,
    readHelpFormEvent,
    readImportFormEvent,
    readImportSummaryFormEvent,
    readLivePostTextFormEvent,
    readPinFormEvent,
    readPinMenuEvent,
    readRotateNowFormEvent,
    readStatusFormEvent,
    readTextFormEvent,
    readThreadFormEvent,
    readThreadsFormEvent,
} from "./requestBodies.js";
import type { JsonObject } from "./requestBodies.js";

// The routes for moderators' actions in Reddit's UI: each menu item and form devvit.json declares. Each answers with
// what the UI shows next, and a failure with its fixed toast, without detail.

/** A route for a moderator's action in Reddit's UI: it answers with what the UI shows next. */
export interface UiRoute {
    readonly path: string;
    /** The handler's name in logs. */
    readonly name: string;
    /** The toast the UI shows when the handler fails: a fixed message, with no detail. */
    readonly failureToast: string;
    readonly handle: (body: JsonObject, context: DevvitContext) => Promise<UiResponse>;
}

const STATUS_FAILURE = "Sticky Manager could not show its status. Try again shortly.";
const HELP_FAILURE = "Sticky Manager could not show its help. Try again shortly.";
const PIN_MENU_FAILURE = "Sticky Manager could not open Pin to slot. Try again shortly.";
const PIN_FORM_FAILURE = "Sticky Manager could not pin that post. Try again shortly.";
const THREADS_FAILURE = "Sticky Manager could not open its threads. Try again shortly.";
const SAVE_FAILURE = "Sticky Manager could not save that change. Try again shortly.";
const IMPORT_FAILURE = "Sticky Manager could not import those thread configs. Try again shortly.";

/**
 * A form's route: its body narrowed by `read` to the handler's event. Typed by the event, so a reader and its handler
 * cannot be paired wrongly.
 */
function formRoute<Event>(
    route: Readonly<{ path: string; name: string; failureToast: string }>,
    read: (body: JsonObject) => Event,
    handle: (event: Event, context: DevvitContext) => Promise<UiResponse>,
): UiRoute {
    return {
        ...route,
        handle: async (body: JsonObject, context: DevvitContext): Promise<UiResponse> =>
            await handle(read(body), context),
    };
}

function withMenu<Event, Menu>(
    bind: (context: DevvitContext) => Menu,
    handle: (event: Event, context: Menu) => Promise<UiResponse>,
): (event: Event, context: DevvitContext) => Promise<UiResponse> {
    return async (event: Event, context: DevvitContext): Promise<UiResponse> => await handle(event, bind(context));
}
function withThreadForm<Event, Menu>(
    select: (operations: ThreadsContext) => Menu,
    handle: (event: Event, menu: Menu) => Promise<UiResponse>,
): (event: Event, context: DevvitContext) => Promise<UiResponse> {
    return withMenu((context: DevvitContext): Menu => select(bindThreads(context)), handle);
}
const STATUS_ROUTES: readonly UiRoute[] = [
    {
        path: "/internal/menu/status",
        name: "Status menu",
        failureToast: STATUS_FAILURE,
        handle: withMenu(bindStatus, onStatusMenu),
    },
    formRoute(
        { path: "/internal/forms/status", name: "Status form", failureToast: STATUS_FAILURE },
        readStatusFormEvent,
        withMenu(bindStatus, onStatusForm),
    ),
];

const HELP_ROUTES: readonly UiRoute[] = [
    {
        path: "/internal/menu/help",
        name: "Help menu",
        failureToast: HELP_FAILURE,
        handle: withMenu(bindHelp, onHelpMenu),
    },
    formRoute(
        { path: "/internal/forms/help", name: "Help form", failureToast: HELP_FAILURE },
        readHelpFormEvent,
        withMenu(bindHelp, onHelpForm),
    ),
];

const PIN_ROUTES: readonly UiRoute[] = [
    formRoute(
        { path: "/internal/menu/pin", name: "Pin menu", failureToast: PIN_MENU_FAILURE },
        readPinMenuEvent,
        withMenu(bindPin, onPinMenu),
    ),
    formRoute(
        { path: "/internal/forms/pin", name: "Pin form", failureToast: PIN_FORM_FAILURE },
        readPinFormEvent,
        withMenu(bindPin, onPinForm),
    ),
];

const THREADS_ROUTES: readonly UiRoute[] = [
    {
        path: "/internal/menu/threads",
        name: "Threads menu",
        failureToast: THREADS_FAILURE,
        handle: withThreadForm(threadForms.menu, onThreadsMenu),
    },
    formRoute(
        { path: "/internal/forms/threads", name: "Threads form", failureToast: THREADS_FAILURE },
        readThreadsFormEvent,
        withThreadForm(threadForms.manage, onThreadsForm),
    ),
    formRoute(
        { path: "/internal/forms/thread", name: "Thread form", failureToast: SAVE_FAILURE },
        readThreadFormEvent,
        withThreadForm(threadForms.edit, onThreadForm),
    ),
    formRoute(
        { path: "/internal/forms/thread-text", name: "Text form", failureToast: SAVE_FAILURE },
        readTextFormEvent,
        withThreadForm(threadForms.text, onTextForm),
    ),
    formRoute(
        { path: "/internal/forms/live-post-text", name: "Live post text form", failureToast: SAVE_FAILURE },
        readLivePostTextFormEvent,
        withThreadForm(threadForms.ownText, onLivePostTextForm),
    ),
    formRoute(
        { path: "/internal/forms/delete-thread", name: "Delete form", failureToast: SAVE_FAILURE },
        readDeleteFormEvent,
        withThreadForm(threadForms.deletion, onDeleteForm),
    ),
    formRoute(
        { path: "/internal/forms/end-now", name: "End now form", failureToast: SAVE_FAILURE },
        readEndNowFormEvent,
        withThreadForm(threadForms.end, onEndNowForm),
    ),
    formRoute(
        { path: "/internal/forms/rotate-now", name: "Rotate now form", failureToast: SAVE_FAILURE },
        readRotateNowFormEvent,
        withThreadForm(threadForms.rotate, onRotateNowForm),
    ),
    formRoute(
        { path: "/internal/forms/add-thread", name: "Add form", failureToast: SAVE_FAILURE },
        readAddFormEvent,
        withThreadForm(threadForms.add, onAddForm),
    ),
    formRoute(
        { path: "/internal/forms/import", name: "Import form", failureToast: IMPORT_FAILURE },
        readImportFormEvent,
        withThreadForm(threadForms.imports, onImportForm),
    ),
    formRoute(
        { path: "/internal/forms/import-summary", name: "Import summary form", failureToast: IMPORT_FAILURE },
        readImportSummaryFormEvent,
        withThreadForm(threadForms.imports, onImportSummaryForm),
    ),
];

export const UI_ROUTES: readonly UiRoute[] = [...STATUS_ROUTES, ...HELP_ROUTES, ...PIN_ROUTES, ...THREADS_ROUTES];
