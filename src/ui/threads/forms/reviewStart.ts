import type { UiResponse } from "@devvit/web/shared";
import { configurationPorts, rotationPorts } from "../../../composition/index.js";
import { readForManagement, changeThreadConfigs, planChange, fingerprint } from "../../../configuration/index.js";
import type { ChangeOutcome, ChangeRequest, ThreadConfig } from "../../../configuration/index.js";
import { preview } from "../../../rotation/index.js";
import type { Preview } from "../../../rotation/index.js";
import { identityField } from "../../shared/selectFields.js";
import { shownText } from "../../shared/shownText.js";
import type { ThreadsContext } from "./threadAccess.js";

type Review = Readonly<{ kind: "preview"; data: Preview }>;
type Target = Readonly<{ name: string; inspect: boolean; review: string | undefined }>;
export function showPreview(response: UiResponse, data: Preview, inspect = false): UiResponse {
    const shown = response.showForm;
    if (shown === undefined) {
        return response;
    }
    const { form } = shown;
    return {
        showForm: {
            name: shown.name,
            form: {
                ...form,
                title: inspect ? "Preview changes" : "Review before starting",
                description: inspect
                    ? "Nothing saved. The example assumes the thread runs. Choose Save to apply these settings or cancel to discard."
                    : "Nothing saved. Check the preview, then confirm. Changed settings require a fresh review.",
                fields: [
                    identityField("review", "Review", {
                        label: inspect ? "Preview only" : "Confirm these settings",
                        value: data.token,
                    }),
                    shownText("preview", "What will happen", data.text),
                    ...form.fields,
                ],
                acceptLabel: inspect ? "Continue" : "Confirm and start",
            },
        },
    };
}

type Proposal = Readonly<{ config: ThreadConfig; version: string; target: Target }>;
async function decide(
    request: ChangeRequest,
    proposal: Proposal,
    context: ThreadsContext,
): Promise<Review | ChangeOutcome> {
    const { config, version, target } = proposal;
    const data = await preview(config, rotationPorts(context));
    const token = fingerprint([version, request.moderator, context.subredditId, data.token, context.appSlug]);
    if (target.inspect || token !== target.review) {
        return { kind: "preview", data: { token, text: `Posting as u/${context.appSlug}\n${data.text}` } };
    }
    return await changeThreadConfigs(
        { ...request, expected: { kind: "list", fingerprint: version } },
        configurationPorts(context),
    );
}
async function plan(
    request: ChangeRequest,
    state: Readonly<{ configs: readonly ThreadConfig[]; version: string; target: Target }>,
    context: ThreadsContext,
): Promise<Review | ChangeOutcome> {
    const { configs, version, target } = state;
    const result = planChange(configs, request.change, { at: new Date(), moderator: request.moderator });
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
async function reviewed(
    request: ChangeRequest,
    target: Target,
    context: ThreadsContext,
): Promise<Review | ChangeOutcome> {
    const ports = configurationPorts(context);
    const list = await readForManagement(ports);
    if (list.kind === "unreadable") {
        return { kind: "unreadable" };
    }
    const { configs, listFingerprint } = list;
    const prior = configs.find((item: ThreadConfig): boolean => item.name === target.name);
    if (request.expected.kind === "thread" && fingerprint(prior) !== request.expected.fingerprint) {
        return target.inspect ? { kind: "stale" } : await changeThreadConfigs(request, ports);
    }
    return await plan(request, { configs, version: listFingerprint, target }, context);
}
export async function saveOrReview(
    request: ChangeRequest,
    choice: Readonly<{ review: string | undefined; mode: "save" | "start" | "inspect" }>,
    context: ThreadsContext,
): Promise<ChangeOutcome | Review> {
    const { change } = request;
    if (choice.mode !== "save" && (change.kind === "edit" || change.kind === "add")) {
        const name = change.kind === "edit" ? change.configName : change.config.name;
        return await reviewed(request, { name, review: choice.review, inspect: choice.mode === "inspect" }, context);
    }
    return await changeThreadConfigs(request, configurationPorts(context));
}
