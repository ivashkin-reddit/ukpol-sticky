import { planChange, fingerprint } from "../../configuration/index.js";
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
async function reviewed(request: ChangeRequest, target: Target, context: Management): Promise<Review | ChangeOutcome> {
    const list = await context.read();
    if (list.kind === "unreadable") {
        return { kind: "unreadable" };
    }
    const { configs, listFingerprint } = list;
    const prior = configs.find((item: ThreadConfig): boolean => item.name === target.name);
    if (request.expected.kind === "thread" && fingerprint(prior) !== request.expected.fingerprint) {
        return target.inspect ? { kind: "stale" } : await context.save(request);
    }
    return await plan(request, { configs, version: listFingerprint, target }, context);
}
export async function saveOrReview(
    request: ChangeRequest,
    choice: Readonly<{ review: string | undefined; mode: "save" | "start" | "inspect" }>,
    context: Management,
): Promise<ChangeOutcome | Review> {
    const { change } = request;
    if (choice.mode !== "save" && (change.kind === "edit" || change.kind === "add")) {
        const name = change.kind === "edit" ? change.configName : change.config.name;
        return await reviewed(request, { name, review: choice.review, inspect: choice.mode === "inspect" }, context);
    }
    return await context.save(request);
}
