import type { UiResponse } from "@devvit/web/shared";
import { fingerprint } from "../../../configuration/views.js";
import type { LivePostView } from "../../../rotation/views.js";
import { THREAD_FORM_NAMES } from "../fields/threadFields.js";
import type { TextValues } from "../fields/threadFields.js";
import { noLivePostNotice } from "../fields/threadText.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import { readThreads, findThread, livePostOf, showMissing, showThread, noticed } from "../forms/threadViews.js";
import type { Again } from "../forms/threadViews.js";
import { layOutLivePostText, layOutText } from "./textForms.js";
/** The text form for `configName`, with the live post's own text, if any, to keep or replace. */
export async function showText(
    configName: string,
    again: Again<TextValues>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const threads = await readThreads(context);
    const config = findThread(threads, configName);
    if (config === undefined) {
        return await showMissing(threads, configName, context);
    }

    const livePost = await livePostOf(configName, context);
    const { opened, ...shownAgain } = again;
    const form = layOutText({
        config,
        fingerprint: opened?.fingerprint ?? fingerprint(config),
        fields: opened?.fields,
        ownText: livePost?.ownText,
        ...shownAgain,
    });
    return { showForm: { name: THREAD_FORM_NAMES.text, form } };
}

/** The live post text form for `livePost`, showing the moderator's text if given, else the post's. */
export function showLivePostTextOf(configName: string, livePost: LivePostView, again: Again<string>): UiResponse {
    const form = layOutLivePostText({
        configName,
        livePost,
        fingerprint: again.opened?.fingerprint ?? fingerprint(livePost.body),
        text: again.values ?? livePost.body,
        help: again.help,
        notice: again.notice,
    });
    return { showForm: { name: THREAD_FORM_NAMES.livePostText, form } };
}

/** The live post text form for `configName`'s live post now; its thread form when it has none. */
export async function showLivePostText(
    configName: string,
    again: Again<string>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const livePost = await livePostOf(configName, context);
    return livePost === undefined
        ? await showThread(configName, noticed(noLivePostNotice(configName)), context)
        : showLivePostTextOf(configName, livePost, again);
}
