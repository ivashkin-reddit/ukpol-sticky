import { planChange, fingerprint, startsRunning } from "../../configuration/index.js";
import type { ChangeOutcome, ChangeRequest, ThreadConfig } from "../../configuration/index.js";
import type { Preview } from "../../rotation/index.js";
import type { Management } from "../ports.js";

type Review = Readonly<{ kind: "preview"; data: Preview & Readonly<{ appSlug: string }> }>;
type Target = Readonly<{ name: string; inspect: boolean; review: string | undefined }>;
type Proposal = Readonly<{ config: ThreadConfig; version: string; target: Target }>;
async function decide(
    request: ChangeRequest,
    proposal: Proposal,
    context: Management,
): Promise<Review | ChangeOutcome> {
    const { config, version, target } = proposal;
    const data = await context.preview(config);
    const token = fingerprint([version, request.moderator, context.subredditId, data.token, context.appSlug]);
    if (target.inspect || token !== target.review) {
        return { kind: "preview", data: { ...data, token, appSlug: context.appSlug } };
    }
    return await context.save({ ...request, expected: { kind: "list", fingerprint: version } });
}
async function plan(
    request: ChangeRequest,
    state: Readonly<{ configs: readonly ThreadConfig[]; version: string; target: Target }>,
    context: Management,
): Promise<Review | ChangeOutcome> {
    const { configs, version, target } = state;
    const result = planChange(configs, request.change, { at: context.now(), moderator: request.moderator });
    if (result.kind === "refused") {
        return result;
    }
    if (result.kind === "unchanged" && !target.inspect) {
        return { kind: "repeated" };
    }
    const after = result.kind === "planned" ? result.configs : configs;
    const config = after.find((item: ThreadConfig): boolean => item.name === target.name);
    return config === undefined ? { kind: "stale" } : await decide(request, { config, version, target }, context);
}
type SettingsRequest = Omit<ChangeRequest, "change" | "expected"> &
    (
        | Readonly<{ change: Extract<ChangeRequest["change"], { kind: "add" }>; expected: Readonly<{ kind: "none" }> }>
        | Readonly<{
              change: Extract<ChangeRequest["change"], { kind: "edit" }>;
              expected: Extract<ChangeRequest["expected"], { kind: "thread" }>;
          }>
    );

async function mismatch(
    request: SettingsRequest,
    configs: readonly ThreadConfig[],
    context: Management,
): Promise<ChangeOutcome> {
    const result = planChange(configs, request.change, { at: context.now(), moderator: request.moderator });
    if (result.kind === "unchanged") {
        return { kind: "repeated" };
    }
    if (request.expected.kind !== "thread") {
        return { kind: "stale" };
    }
    const name = request.expected.configName;
    return await context.conflict(
        name,
        configs.find((config): boolean => config.name === name),
    );
}

async function reviewed(
    request: SettingsRequest,
    target: Target,
    context: Management,
): Promise<Review | ChangeOutcome> {
    const list = await context.read();
    if (list.kind === "unreadable") {
        return { kind: "unreadable" };
    }
    const { configs, listFingerprint } = list;
    const prior = configs.find((item: ThreadConfig): boolean => item.name === target.name);
    if (
        request.expected.kind === "thread" &&
        (prior === undefined || fingerprint(prior) !== request.expected.fingerprint)
    ) {
        // A preview never saved anything, even when the proposed values happen to match now.
        return target.inspect ? await context.conflict(target.name, prior) : await mismatch(request, configs, context);
    }
    if (
        !target.inspect &&
        request.change.kind === "edit" &&
        prior !== undefined &&
        !startsRunning(prior, request.change.settings)
    ) {
        return await context.save(request);
    }
    return await plan(request, { configs, version: listFingerprint, target }, context);
}

export async function saveOrReview(
    request: SettingsRequest,
    choice: Readonly<{ review: string | undefined; inspect: boolean }>,
    context: Management,
): Promise<ChangeOutcome | Review> {
    const { change, expected } = request;
    if (change.kind === "add" && expected.kind === "none") {
        if (!choice.inspect && !startsRunning(undefined, change.config)) {
            return await context.save(request);
        }
        return await reviewed(request, { name: change.config.name, ...choice }, context);
    }
    if (change.kind === "edit" && expected.kind === "thread" && change.configName === expected.configName) {
        return await reviewed(request, { name: change.configName, ...choice }, context);
    }
    return { kind: "stale" };
}
