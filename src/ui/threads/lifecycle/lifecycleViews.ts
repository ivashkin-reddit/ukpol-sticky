import type { UiResponse } from "@devvit/web/shared";
import { rotationPorts } from "../../../composition/index.js";
import { fingerprint, lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { heldUntil } from "../../../rotation/index.js";
import type { FieldHelp } from "../../shared/selectFields.js";
import { THREAD_FORM_NAMES } from "../fields/threadFields.js";
import { noLivePostNotice } from "../fields/threadText.js";
import type { ThreadsContext } from "../forms/threadAccess.js";
import { livePostOf, showThread, noticed } from "../forms/threadViews.js";
import type { Opened } from "../forms/threadViews.js";
import { layOutDelete } from "./deleteForm.js";
import { layOutEndNow, layOutRotateNow } from "./lifecycleForms.js";
import { alreadyEndedToast } from "./lifecycleText.js";
/** The delete form for `config`, saying whether the thread form held changes it did not save. */
export async function showDelete(
    config: ThreadConfig,
    unsavedEdits: boolean,
    context: ThreadsContext,
): Promise<UiResponse> {
    const livePost = await livePostOf(config.name, context);
    const form = layOutDelete({ config, fingerprint: fingerprint(config), livePost, unsavedEdits });
    return { showForm: { name: THREAD_FORM_NAMES.delete, form } };
}

/** How the End now form is shown: whether the thread form held unsaved changes, and the moderator's final note. */
export type EndNowAgain = Readonly<{
    unsavedEdits: boolean;
    finalNote: string | undefined;
    help: FieldHelp;
    notice: string | undefined;
    opened?: Opened;
}>;

/** The End now form for `config`, naming its live post, if it has one; a thread already ended is told so instead. */
export async function showEndNow(
    config: ThreadConfig,
    again: EndNowAgain,
    context: ThreadsContext,
): Promise<UiResponse> {
    if (lifecycleOf(config) === "ended") {
        return { showToast: alreadyEndedToast(config.name) };
    }

    const livePost = await livePostOf(config.name, context);
    const { opened, ...shownAgain } = again;
    const form = layOutEndNow({
        config,
        fingerprint: opened?.fingerprint ?? fingerprint(config),
        livePost,
        ...shownAgain,
    });
    return { showForm: { name: THREAD_FORM_NAMES.endNow, form } };
}

/** The Rotate now form for `config`'s live post; its thread form, saying so, when it has none to rotate. */
export async function showRotateNow(
    config: ThreadConfig,
    unsavedEdits: boolean,
    context: ThreadsContext,
): Promise<UiResponse> {
    const livePost = await livePostOf(config.name, context);
    if (livePost === undefined) {
        return await showThread(config.name, noticed(noLivePostNotice(config.name)), context);
    }

    const form = layOutRotateNow({
        hold: await heldUntil(config.name, rotationPorts(context)),
        config,
        fingerprint: fingerprint(config),
        livePost,
        unsavedEdits,
    });
    return { showForm: { name: THREAD_FORM_NAMES.rotateNow, form } };
}
