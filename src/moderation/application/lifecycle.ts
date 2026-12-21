import { offersPlainDelete, fingerprint, lifecycleOf } from "../../configuration/index.js";
import type { ThreadConfig } from "../../configuration/index.js";
import type { Management } from "../ports.js";
/**
 * Whether the delete form's handler takes a plain delete: from a form opened on the thread as it stands, only where the
 * form offers one now; a stale form's is left to the change path, which answers it as a conflict naming who changed it.
 */
export async function takesPlainDelete(
    token: Readonly<{ fingerprint: string }>,
    current: ThreadConfig,
    context: Management,
): Promise<boolean> {
    if (token.fingerprint !== fingerprint(current)) {
        return true;
    }

    return offersPlainDelete(current, (await context.live(current.name)) !== undefined);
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
