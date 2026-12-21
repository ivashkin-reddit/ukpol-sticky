import type { UiResponse } from "@devvit/web/shared";
import { forApps } from "../ui/shared/shownText.js";

// Which layout of a form's read-only text each Reddit client gets. The forms and their handlers never know the client:
// they declare read-only text with shownText, which the web shows whole, and this edge lays it out again for the
// Reddit apps, which cannot show it. The client is read from a header Devvit sets on every request; it only chooses
// between two layouts of the same text for the moderator who sent it, so it is read by exact prefix, never stored, and
// logged only when unrecognised.

/** The request header that names the client (`Header.UserAgent` in @devvit/shared-types). */
export const USER_AGENT_HEADER = "devvit-user-agent";

/** Reddit's iOS and Android apps: "Reddit;iOS;2026.46.0.676861", "Reddit;Android;2026.49.0.2649050". */
const APP_PREFIXES: readonly string[] = ["Reddit;iOS;", "Reddit;Android;"];
/** Reddit on the web, desktop and mobile browsers alike: "Reddit;Shreddit;not-provided". */
const WEB_PREFIX = "Reddit;Shreddit;";
/** The most of an unrecognised header a warning quotes. */
const MAX_QUOTED = 100;

export type Client = "app" | "web" | "unrecognised";

/** The client `userAgent` names. */
export function clientOf(userAgent: string | undefined): Client {
    if (userAgent === undefined) {
        return "unrecognised";
    }

    if (APP_PREFIXES.some((prefix: string): boolean => userAgent.startsWith(prefix))) {
        return "app";
    }

    return userAgent.startsWith(WEB_PREFIX) ? "web" : "unrecognised";
}

// WORKAROUND: the Reddit apps get read-only text in the form's description; every other client gets it in boxes.
//   cause: Reddit's iOS and Android apps draw a disabled paragraph at one fixed size, whatever its lineHeight, and do
//     not scroll it, so longer text is cut off; the web collapses a description's line breaks into one block. Probed
//     on desktop and mobile Chrome, the Android app and the iOS app, 2026-12-10 and 12-14.
//   blocked: no Devvit form element shows multi-line read-only text in full on every client, and a menu or form
//     response can only show a form, show a toast or navigate (UiResponse); a web view needs a custom post, which
//     the help spec rules out.
//   fix: one layout for every client: shownText's boxes, with this function and forApps deleted.
//   until: Devvit's forms show a read-only text element in full, with its line breaks, on every client.
/**
 * `response` laid out for the client `userAgent` names: a form's read-only text moves into its description for the
 * Reddit apps; every other client gets the response as built. A form shown to an unrecognised client is logged, since
 * the layouts' premise may have changed.
 */
export function layOutForClient(response: UiResponse, userAgent: string | undefined, routeName: string): UiResponse {
    const { showForm } = response;
    if (showForm === undefined) {
        return response;
    }

    const client = clientOf(userAgent);
    if (client === "unrecognised") {
        const quoted = JSON.stringify((userAgent ?? "none").slice(0, MAX_QUOTED));
        console.warn(`${routeName} showed a form to an unrecognised client, ${quoted}, in the web layout.`);
    }

    return client === "app" ? { ...response, showForm: { ...showForm, form: forApps(showForm.form) } } : response;
}
