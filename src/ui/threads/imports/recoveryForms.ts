import type { Form } from "@devvit/web/shared";
import { getPin, lifecycleOf } from "../../../configuration/views.js";
import type { ThreadConfig, RestoreAction } from "../../../configuration/views.js";
import { THREAD_PROMPTS } from "../../shared/fieldPrompts.js";
import { choiceField, identityField } from "../../shared/selectFields.js";
import { shownText } from "../../shared/shownText.js";
import { yamlField } from "../fields/threadFieldLayouts.js";
import { SOURCE_PASTE, START_FRESH, THREAD_FIELDS } from "../fields/threadFields.js";

interface ReviewView {
    readonly names: readonly string[];
    readonly actions: readonly RestoreAction[];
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
    const again = view.confirming ? "Go back without starting" : "Review again";
    const labels: Readonly<Record<RestoreAction, string>> = {
        again: view.source === START_FRESH ? "Keep the backup and review again" : again,
        confirmFresh: "Confirm start fresh",
        confirmRestart: "Confirm restart and publish",
        restorePaused: "Restore paused",
        reviewRestart: "Review restarting all previously running threads",
    };
    return view.actions.map((value: RestoreAction): Readonly<{ value: string; label: string }> => ({
        label: labels[value],
        value,
    }));
}

function instructions(view: ReviewView): string {
    if (view.source === START_FRESH) {
        return "Starting fresh will supersede the current backup with empty settings. Earlier revisions stay in the wiki history. Cancel to keep your backup.";
    }
    const { names } = view;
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
