import type { RotationPorts } from "../../ports.js";
import { forgetThreadConfigs } from "../publication/forgetThreadConfigs.js";
import type { ForgetPorts } from "../publication/forgetThreadConfigs.js";
import { requestThreadRefresh } from "./refreshSchedule.js";
import type { SchedulePorts } from "./refreshSchedule.js";

// What a saved change asks of rotation, through configuration's ThreadRefreshes port, which src/composition/index.ts wires
// to these: a refresh of a thread it changed, deleted threads forgotten, and a live post's own text forgotten before its
// new body applies. A paused thread's refreshes stop through stopRefreshing (refreshSchedule.ts).

/** Requests a refresh of a thread a saved change touched, due in a second; `reason` says who or what asked. */
export async function requestRefreshOf(configName: string, reason: string, ports: SchedulePorts): Promise<void> {
    await requestThreadRefresh(configName, ports);
    console.log(`Requested a refresh of thread config ${configName}: ${reason}.`);
}

/**
 * Forgets deleted threads, each under its lock, logging each with the live post it leaves; one a refresh holds is left
 * for the next refresh check.
 */
export async function forgetDeletedThreads(configNames: readonly string[], ports: ForgetPorts): Promise<void> {
    await forgetThreadConfigs(configNames, ports);
}

/** Forgets the own text of the thread's live post, so its next refresh gives it the thread's body. */
export async function dropOwnText(configName: string, ports: Pick<RotationPorts, "livePosts">): Promise<void> {
    const postId = await ports.livePosts.get(configName);
    if (postId !== undefined) {
        await ports.livePosts.forgetOwnText(postId);
        console.log(
            `Live post ${postId} of thread config ${configName} takes its thread's new body: its own text is forgotten.`,
        );
    }
}
