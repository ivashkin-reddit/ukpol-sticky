import type { Form } from "@devvit/web/shared";
import { getPin, lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, identityField } from "../../shared/selectFields.js";
import { shownText } from "../../shared/shownText.js";
import { yamlField } from "../fields/threadFieldLayouts.js";
import { SOURCE_PASTE, START_FRESH, THREAD_FIELDS } from "../fields/threadFields.js";

interface ReviewView {
    readonly restartProblems: readonly string[];
    readonly confirming: boolean;
    readonly configs: readonly ThreadConfig[];
    readonly token: string;
    readonly problems: readonly string[];
    readonly revision: string;
    readonly source: string;
    readonly yaml: string | undefined;
}

function describeThread(config: ThreadConfig): string {
    const pin = getPin(config);
    const other = pin.kind === "keepSlot" ? "same slot or last" : "no pin";
    const place = pin.kind === "slot" ? `slot ${String(pin.slot)}` : other;
    return `${config.name} (${lifecycleOf(config)}, ${place})`;
}

function choices(view: ReviewView): readonly Readonly<{ label: string; value: string }>[] {
    if (view.source === START_FRESH) {
        return [
            { label: "Keep the backup and review again", value: "again" },
            { label: "Confirm start fresh", value: "confirmFresh" },
        ];
    }
    if (view.confirming) {
        return [
            { label: "Go back without starting", value: "again" },
            { label: "Confirm restart and publish", value: "confirmRestart" },
        ];
    }
    const options = [{ label: "Review again", value: "again" }];
    if (view.problems.length === 0 && view.configs.length > 0) {
        options.unshift({ label: "Restore paused", value: "restorePaused" });
    }
    if (view.restartProblems.length === 0 && view.configs.some((config: ThreadConfig): boolean => config.enabled)) {
        options.push({ label: "Review restarting all previously running threads", value: "reviewRestart" });
    }
    return options;
}

function instructions(view: ReviewView): string {
    if (view.source === START_FRESH) {
        return "Starting fresh will supersede the current backup with empty settings. Earlier revisions stay in the wiki history. Cancel to keep your backup.";
    }
    const names = view.configs
        .filter((config: ThreadConfig): boolean => config.enabled)
        .map((config: ThreadConfig): string => config.name);
    const restarting = `${String(names.length)} would publish new posts immediately on restart: ${names.join(", ")}.`;
    if (view.confirming) {
        return `${restarting} Check for existing posts and pins first. Confirm only to restart all listed threads.`;
    }
    return [
        `Review ${String(view.configs.length)} threads. Restore paused keeps ended threads ended and publishes nothing.`,
        ...(names.length === 0 ? [] : [restarting]),
    ].join(" ");
}

export function layOutRecovery(view: ReviewView): Form {
    const options = choices(view);
    return {
        title: view.confirming ? "Confirm restart" : "Review backup",
        description: instructions(view),
        fields: [
            identityField(THREAD_FIELDS.summaryOf, "Source", { label: view.source, value: view.token }),
            shownText(
                THREAD_FIELDS.changes,
                "Saved settings",
                [
                    `Latest revision ${view.revision}`,
                    ...view.configs.map(describeThread),
                    ...new Set([...view.problems, ...view.restartProblems]),
                ].join("\n"),
            ),
            ...(view.source === SOURCE_PASTE ? [yamlField(view.yaml ?? "", THREAD_PROMPTS.summaryYaml, {})] : []),
            choiceField(
                {
                    name: THREAD_FIELDS.next,
                    label: "Next",
                    options,
                    chosen: options[0]?.value,
                    standing: THREAD_PROMPTS.next,
                },
                {},
            ),
        ],
        acceptLabel: "Continue",
        cancelLabel: "Cancel",
    };
}
