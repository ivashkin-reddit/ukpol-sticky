import { offersPlainDelete, fingerprint, lifecycleOf } from "../../configuration/index.js";
import type { ThreadConfig, ChangeOutcome, ChangeRequest } from "../../configuration/index.js";
import type { Management } from "../ports.js";

type ThreadTarget = Readonly<{ configName: string; fingerprint: string; moderator: string }>;
type TextRequest = ThreadTarget &
    Readonly<{ texts: Extract<ChangeRequest["change"], { kind: "editText" }>["texts"]; dropOwnText: boolean }>;
export async function editText(request: TextRequest, context: Pick<Management, "save">): Promise<ChangeOutcome> {
    const { configName, moderator, texts, dropOwnText } = request;
    return await context.save({
        change: { kind: "editText", configName, texts },
        expected: { kind: "thread", configName, fingerprint: request.fingerprint },
        moderator,
        dropOwnText,
    });
}

type DeleteTarget = ThreadTarget & Readonly<{ postId: string | null }>;

async function deleteCurrent(
    request: DeleteTarget,
    configs: readonly ThreadConfig[],
    context: Management,
): Promise<ChangeOutcome | Readonly<{ kind: "notOffered"; current: ThreadConfig }>> {
    const { configName, moderator } = request;
    const current = configs.find((config): boolean => config.name === configName);
    if (current === undefined) {
        return { kind: "repeated" };
    }
    if (fingerprint(current) !== request.fingerprint) {
        return await context.conflict(configName, current);
    }
    if (!offersPlainDelete(current, (await context.live(configName)) !== undefined)) {
        return { kind: "notOffered", current };
    }
    return await context.save({
        change: { kind: "delete", configName },
        expected: { kind: "thread", configName, fingerprint: request.fingerprint, postId: request.postId },
        moderator,
        dropOwnText: false,
    });
}

export async function deleteThread(
    request: DeleteTarget,
    context: Management,
): Promise<ChangeOutcome | Readonly<{ kind: "notOffered"; current: ThreadConfig }>> {
    const list = await context.read();
    if (list.kind === "unreadable") {
        return { kind: "unreadable" };
    }
    return await deleteCurrent(request, list.configs, context);
}

export type PauseRequest = Readonly<{ moderator: string; confirmation: string | undefined }>;
type PauseResult =
    | Readonly<{ kind: "stale" | "empty" }>
    | Readonly<{ kind: "preview"; names: readonly string[]; active: readonly string[]; version: string }>
    | Readonly<{ kind: "paused"; count: number }>;
async function commitPause(
    moderator: string,
    review: Readonly<{ count: number; version: string }>,
    ports: Management,
): Promise<PauseResult> {
    const outcome = await ports.save({
        change: { kind: "pauseAll" },
        expected: { kind: "list", fingerprint: review.version },
        moderator,
        dropOwnText: false,
    });
    return outcome.kind === "saved" ? { kind: "paused", count: review.count } : { kind: "stale" };
}

export async function pauseRunning(request: PauseRequest, ports: Management): Promise<PauseResult> {
    const list = await ports.read();
    if (list.kind !== "readable") {
        return { kind: "stale" };
    }
    const names = list.configs
        .filter((config: ThreadConfig): boolean => lifecycleOf(config) === "running")
        .map((config: ThreadConfig): string => config.name);
    if (names.length === 0) {
        return { kind: "empty" };
    }
    if (request.confirmation === undefined) {
        return { kind: "preview", names, version: list.listFingerprint, active: await ports.active() };
    }
    return request.confirmation === list.listFingerprint
        ? await commitPause(request.moderator, { count: names.length, version: list.listFingerprint }, ports)
        : { kind: "stale" };
}
