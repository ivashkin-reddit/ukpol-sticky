import { THREAD_LIMITS } from "../../../configuration/views.js";
import type { Preview } from "../../../rotation/views.js";
import { formatUtc } from "../../shared/displayText.js";

export type StartReview = Preview & Readonly<{ appSlug: string }>;
function effectText(effect: Preview["effect"]): string {
    switch (effect.kind) {
        case "publish":
            return "Publish the first post on the next refresh.";
        case "end":
            return `End ${effect.id} immediately without a replacement.`;
        case "rotate":
            return `Replace ${effect.id} on the next refresh.`;
        case "keep":
            return `Keep ${effect.id} and its title. ${effect.custom ? "Its custom text stays in place." : "Apply the saved body and any pin change."}`;
    }
}
function pinText(pin: Preview["pin"]): string {
    switch (pin.kind) {
        case "none":
            return "No pin requested.";
        case "full":
            return `Slot ${String(pin.slot)} requested. All six highlights are occupied. Automatic replacement waits for room to pin. Check the highlights before proceeding.`;
        case "requested":
            return `Requested slot ${String(pin.slot)}. ${pin.occupant === undefined ? "Reddit may close gaps." : `${pin.occupant} is there now and may move.`}`;
    }
}
function dueText(date: Preview["dates"][number]): string {
    return `${date.ends ? "Ends" : "Rotates"} ${formatUtc(date.at)}`;
}
export function previewText(data: StartReview): string {
    const lines = [
        `Posting as u/${data.appSlug}`,
        effectText(data.effect),
        data.held === undefined ? "" : `Automatic posting held until ${data.held.toISOString()}.`,
        pinText(data.pin),
        "Check Mod Tools for scheduled posts and other bots that could post or pin at the same time.",
        `Title if published now (${String(THREAD_LIMITS.title - data.title.length)} characters left) — ${data.title}`,
        ...data.dates.map(dueText),
        data.cap === undefined ? "" : `A cap of ${String(data.cap)} comments can trigger this earlier.`,
        data.lock ? "Lock the outgoing post on rotation." : "Leave the outgoing post unlocked on rotation.",
        `Body\n${data.body}`,
        `End note example\n${data.endNote ?? "None"}`,
        `Final note\n${data.finalNote ?? "None"}`,
    ];
    return lines.filter(Boolean).join("\n");
}
