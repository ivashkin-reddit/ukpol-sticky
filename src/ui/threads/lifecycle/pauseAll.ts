import type { UiResponse } from "@devvit/web/shared";
import { choiceField, identityField } from "../../shared/selectFields.js";
import { THREAD_FORM_NAMES } from "../fields/threadFields.js";
import type { ThreadsFormEvent } from "../fields/threadFields.js";
import { confirmationToken, confirmationValue } from "../fields/threadTokens.js";
import type { ThreadsContext } from "../forms/threadAccess.js";

const STALE = { showToast: "No threads paused. Reopen Threads to check the current list." };
function confirmPause(names: readonly string[], version: string, active: readonly string[]): UiResponse {
    const pending = active.length === 0 ? "" : ` Already in progress or awaiting review — ${active.join(", ")}.`;
    return {
        showForm: {
            name: THREAD_FORM_NAMES.threads,
            form: {
                title: "Pause all running threads?",
                description: `Pause ${String(names.length)} — ${names.join(", ")}. Current posts and pins stay in place. Work already sent to Reddit can finish. Resume each thread individually.${pending}`,
                fields: [
                    identityField("open", "Affected threads", {
                        label: names.join(", "),
                        value: confirmationToken("pause", version),
                    }),
                    choiceField(
                        {
                            name: "decision",
                            label: "Confirm",
                            options: [
                                { label: "Keep running", value: "keep" },
                                { label: "Pause all listed threads", value: "pause" },
                            ],
                            chosen: "keep",
                        },
                        {},
                    ),
                ],
                acceptLabel: "Pause all",
                cancelLabel: "Cancel",
            },
        },
    };
}
export async function pauseAll(
    event: ThreadsFormEvent,
    context: ThreadsContext,
    moderator: string,
): Promise<UiResponse> {
    const confirmation = confirmationValue(event.open, "pause");
    if (event.open !== "action:pauseAll" && (event.decision !== "pause" || confirmation === undefined)) {
        return STALE;
    }
    const result = await context.pauseRunning({ moderator, confirmation });
    switch (result.kind) {
        case "stale":
            return STALE;
        case "empty":
            return { showToast: "No threads are running." };
        case "preview":
            return confirmPause(result.names, result.version, result.active);
        case "paused":
            return { showToast: `Paused ${String(result.count)} threads. Resume them individually.` };
    }
}
