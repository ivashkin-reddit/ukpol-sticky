import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts, rotationPorts } from "./composition.js";
import { changeThreadConfigs } from "./configuration/index.js";
import type { ThreadConfig } from "./configuration/index.js";
import type { ThreadsContext } from "./threadAccess.js";
import { choiceField, identityField } from "./threadFieldLayouts.js";
import { THREAD_FORM_NAMES } from "./threadFields.js";
import type { ThreadsFormEvent } from "./threads.js";

const STALE = { showToast: "No threads paused. Reopen Threads to check the current list." };
async function confirmPause(names: readonly string[], version: string, context: ThreadsContext): Promise<UiResponse> {
    const ports = rotationPorts(context);
    const [handovers, endings, writes] = await Promise.all([
        ports.livePosts.handovers(),
        ports.livePosts.endings(),
        ports.journal.all(),
    ]);
    const active = new Set([...Object.keys(handovers), ...Object.keys(endings), ...Object.keys(writes)]);
    const pending = active.size === 0 ? "" : ` Already in progress or awaiting review — ${[...active].join(", ")}.`;
    return {
        showForm: {
            name: THREAD_FORM_NAMES.threads,
            form: {
                title: "Pause all running threads?",
                description: `Pause ${String(names.length)} — ${names.join(", ")}. Current posts and pins stay in place. Work already sent to Reddit can finish. Resume each thread individually.${pending}`,
                fields: [
                    identityField("open", "Affected threads", { label: names.join(", "), value: `pause:${version}` }),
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
async function choosePause(
    event: ThreadsFormEvent,
    choice: Readonly<{ running: readonly string[]; listFingerprint: string; moderator: string }>,
    context: ThreadsContext,
): Promise<UiResponse> {
    const { running, listFingerprint, moderator } = choice;
    if (running.length === 0) {
        return { showToast: "No threads are running." };
    }
    if (event.open === "action:pauseAll") {
        return await confirmPause(running, listFingerprint, context);
    }
    if (event.decision !== "pause" || event.open !== `pause:${listFingerprint}`) {
        return STALE;
    }
    const outcome = await changeThreadConfigs(
        {
            change: { kind: "pauseAll" },
            expected: { kind: "list", fingerprint: listFingerprint },
            moderator,
            dropOwnText: false,
        },
        configurationPorts(context),
    );
    return outcome.kind === "saved"
        ? { showToast: `Paused ${String(running.length)} threads. Resume them individually.` }
        : STALE;
}

export async function pauseAll(
    event: ThreadsFormEvent,
    context: ThreadsContext,
    moderator: string,
): Promise<UiResponse> {
    const ports = configurationPorts(context);
    const { list, listFingerprint } = await ports.threadConfigStore.read();
    if (list.kind !== "readable") {
        return STALE;
    }
    const running = list.configs
        .filter((config: ThreadConfig): boolean => config.enabled)
        .map((config: ThreadConfig): string => config.name);
    return await choosePause(event, { running, listFingerprint, moderator }, context);
}
