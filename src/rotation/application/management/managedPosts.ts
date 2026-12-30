import { getPin } from "../../../configuration/index.js";
import type { Pin, ThreadConfig } from "../../../configuration/index.js";
import type { ThreadNameOf } from "../../../highlights/index.js";
import type { RotationPorts } from "../../ports.js";

// A post as a managed thread's: whose live post it is, and the lock its refreshes hold, which a moderator's pin of it
// holds too.

/** Resolve ownership again after locking, including posts involved in handovers. */
export async function managedPostNames(ports: Pick<RotationPorts, "livePosts">): Promise<ThreadNameOf> {
    const [livePosts, handovers] = await Promise.all([ports.livePosts.all(), ports.livePosts.handovers()]);
    const names = new Map<string, string>();
    for (const [name, handover] of Object.entries(handovers)) {
        names.set(handover.newPostId, name);
        if (handover.oldPostId !== undefined) {
            names.set(handover.oldPostId, name);
        }
    }
    for (const [name, id] of Object.entries(livePosts)) {
        names.set(id, name);
    }
    return (postId: string): string | undefined => names.get(postId);
}

/** Releases the thread config's lock after `run`, whether it succeeded or failed. */
async function runHolding<Result>(
    configName: string,
    run: () => Promise<Result>,
    ports: Pick<RotationPorts, "threadLocks">,
): Promise<Result> {
    try {
        return await run();
    } finally {
        await ports.threadLocks.unlock(configName);
    }
}

/**
 * Runs `run` holding the lock of the thread config whose live post (or unfinished handover's post) `postId` is, as a
 * refresh does, so a moderator's pin never interleaves with its rotation; any other post runs without a lock. Busy
 * while another invocation holds that lock.
 */
export async function holdLivePostLock<Result>(
    postId: string,
    run: (threadNameOf: ThreadNameOf) => Promise<Result>,
    ports: Pick<RotationPorts, "livePosts" | "threadLocks">,
): Promise<Readonly<{ kind: "busy" }> | Readonly<{ kind: "ran"; result: Result }>> {
    const names = await managedPostNames(ports);
    const configName = names(postId);
    if (configName === undefined) {
        return { kind: "ran", result: await run(names) };
    }

    if (!(await ports.threadLocks.tryLock(configName))) {
        return { kind: "busy" };
    }

    return await runHolding(
        configName,
        async (): Promise<Readonly<{ kind: "busy" }> | Readonly<{ kind: "ran"; result: Result }>> => {
            const current = await managedPostNames(ports);
            if (current(postId) !== configName) {
                return { kind: "busy" };
            }
            return { kind: "ran", result: await run(current) };
        },
        ports,
    );
}

/** The thread config whose live post a post is, and how it pins its live posts. */
export interface ManagingThread {
    readonly configName: string;
    readonly pin: Pin;
}

/** The thread config, running or paused, whose live post `postId` is; undefined for any other post. */
export async function findManagingThread(
    postId: string,
    ports: Readonly<{
        livePosts: Pick<RotationPorts["livePosts"], "all">;
        threadConfigs: RotationPorts["threadConfigs"];
    }>,
): Promise<ManagingThread | undefined> {
    const [livePosts, configs] = await Promise.all([ports.livePosts.all(), ports.threadConfigs()]);
    const config = configs.find(
        (candidate: ThreadConfig): boolean =>
            Object.hasOwn(livePosts, candidate.name) && livePosts[candidate.name] === postId,
    );
    return config === undefined ? undefined : { configName: config.name, pin: getPin(config) };
}
