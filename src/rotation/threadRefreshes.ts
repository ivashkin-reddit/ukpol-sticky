import { forgetThreadConfigs } from "./forgetThreadConfigs.js";
import type { ForgetPorts } from "./forgetThreadConfigs.js";
import type { RotationPorts } from "./ports.js";
import { requestThreadRefresh } from "./refreshSchedule.js";
import type { SchedulePorts } from "./refreshSchedule.js";

// What a saved change asks of rotation, through configuration's ThreadRefreshes port, which src/composition.ts wires
// to these: a refresh of a thread it changed, deleted threads forgotten, and a live post's own text forgotten before its
// new body applies. A paused thread's refreshes stop through stopRefreshing (refreshSchedule.ts).

/** Requests a refresh of a thread a moderator changed, due in a second. */
export async function requestRefreshOf(configName: string, ports: SchedulePorts): Promise<void> {
    await requestThreadRefresh(configName, ports);
    console.log(`Requested a refresh of thread config ${configName}: a moderator changed it.`);
}

/** Forgets deleted threads, each under its lock; one a refresh holds is left for the next refresh check. */
export async function forgetDeletedThreads(configNames: readonly string[], ports: ForgetPorts): Promise<void> {
    const forgotten = await forgetThreadConfigs(configNames, ports);
    if (forgotten.length > 0) {
        console.log(`Forgot deleted thread configs: ${forgotten.join(", ")}.`);
    }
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
