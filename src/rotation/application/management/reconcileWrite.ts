import { fingerprint, lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { HighlightSession } from "../../../highlights/index.js";
import { matches, conflicts } from "../../domain/recoveryRules.js";
import type { PendingWrite, RotationPorts } from "../../ports.js";
import { refreshUnlocked, rotateLivePost } from "../publication/threadRefresh.js";
import type { ThreadOutcome } from "../publication/threadRefresh.js";
import { recordedRefresh } from "../rotation.js";
import { findThreadConfig } from "../scheduling/refreshSchedule.js";
import { managedPostNames } from "./managedPosts.js";

interface Decision {
    readonly moderator: string;
    readonly token: string;
    readonly appSlug: string;
    readonly subredditId: string;
    readonly id: string | undefined;
}
type Result = "resolved" | "refused";
async function readResult<T>(id: string, read: (thingId: string) => Promise<T>): Promise<T | undefined> {
    try {
        return await read(id);
    } catch {
        console.warn(`Could not verify Reddit result ${id}. The write remains on hold for moderator review.`);
        return undefined;
    }
}

async function verifyPost(op: PendingWrite, request: Decision, ports: RotationPorts): Promise<boolean> {
    const { id } = request;
    if (id === undefined || id === op.parent || !/^t3_[0-9a-z]+$/v.test(id)) {
        return false;
    }
    const post = await readResult(id, ports.posts.get);
    return (
        post !== undefined &&
        matches(post, op, { ...request, now: ports.now() }) &&
        fingerprint([post.title, post.body]) === op.content
    );
}
async function verify(op: PendingWrite, request: Decision, ports: RotationPorts): Promise<boolean> {
    if (request.id === undefined) {
        return true;
    }
    if (op.kind === "post") {
        return await verifyPost(op, request, ports);
    }
    if (!/^t1_[0-9a-z]+$/v.test(request.id)) {
        return false;
    }
    const comment = await readResult(request.id, ports.posts.getComment);
    return (
        comment !== undefined &&
        matches(comment, op, { ...request, now: ports.now() }) &&
        comment.postId === op.parent &&
        comment.parentId === op.parent &&
        fingerprint([op.kind, op.parent, comment.body]) === op.version
    );
}
async function current(config: ThreadConfig, op: PendingWrite, ports: RotationPorts): Promise<boolean> {
    const { name } = config;
    switch (op.kind) {
        case "post":
            return (
                op.parent === (await ports.livePosts.get(name)) &&
                fingerprint({ ...config, enabled: true }) === op.version
            );
        case "endNote":
            return op.parent === (await ports.livePosts.handovers())[name]?.oldPostId;
        case "finalNote":
            return op.parent === (await ports.livePosts.endings())[name]?.postId;
    }
}
async function applyDecision(
    config: ThreadConfig,
    op: PendingWrite,
    ports: RotationPorts & HighlightSession,
): Promise<ThreadOutcome> {
    if (
        op.kind === "post" &&
        op.manual &&
        op.parent !== undefined &&
        op.result === undefined &&
        lifecycleOf(config) === "running"
    ) {
        await rotateLivePost(await ports.posts.get(op.parent), config, { ...ports, manual: true });
        return "rotated";
    }
    return await refreshUnlocked(config, ports);
}
async function availablePost(
    name: string,
    op: PendingWrite & { readonly result: string },
    ports: RotationPorts,
): Promise<boolean> {
    const { result: id } = op;
    const [claims, parent, owner, endings] = await Promise.all([
        ports.journal.all(),
        ports.livePosts.get(name),
        managedPostNames(ports),
        ports.livePosts.endings(),
    ]);
    return (
        claims[name]?.attempt === op.attempt &&
        claims[name].result === undefined &&
        parent === op.parent &&
        !conflicts(op, id, Object.values(claims)) &&
        owner(id) === undefined &&
        !Object.values(endings).some(({ postId }): boolean => postId === id)
    );
}

async function recordDecision(name: string, op: PendingWrite, ports: RotationPorts): Promise<boolean> {
    if (op.result === undefined) {
        await ports.journal.clear(name);
    } else if (op.kind === "post") {
        const post = { ...op, result: op.result };
        return await ports.journal.attachPost(
            name,
            post,
            async (): Promise<boolean> => await availablePost(name, post, ports),
        );
    } else {
        await ports.journal.store(name, op);
    }
    return true;
}

async function resolve(
    name: string,
    request: Decision,
    ports: RotationPorts & HighlightSession,
): Promise<ThreadOutcome> {
    const op = await ports.journal.read(name);
    const config = findThreadConfig(await ports.threadConfigs(), name);
    if (
        op === undefined ||
        config === undefined ||
        op.attempt !== request.token ||
        op.result !== undefined ||
        !(await current(config, op, ports)) ||
        !(await verify(op, request, ports))
    ) {
        return "skipped";
    }
    // Never consume an explicit retry while another operation can prevent it.
    await ports.reserveHighlights();
    const decision = request.id === undefined ? op : { ...op, result: request.id };
    if (!(await recordDecision(name, decision, ports))) {
        return "skipped";
    }
    console.log(
        `u/${request.moderator} resolved ${op.kind} for thread config ${name} with ${request.id ?? "one retry after checking Reddit"}.`,
    );
    return await applyDecision(config, decision, ports);
}
export async function reconcileWrite(request: Decision, ports: RotationPorts): Promise<Result> {
    const found = Object.entries(await ports.journal.all()).find(
        ([, op]: readonly [string, PendingWrite]): boolean => op.attempt === request.token,
    );
    if (found === undefined) {
        return "refused";
    }
    const config = findThreadConfig(await ports.threadConfigs(), found[0]);
    if (config === undefined) {
        return "refused";
    }
    const outcome = await recordedRefresh(
        config,
        ports,
        async (_config, { reserveHighlights }): Promise<ThreadOutcome> =>
            await resolve(config.name, request, { ...ports, reserveHighlights }),
    );
    return outcome === "skipped" ? "refused" : "resolved";
}
