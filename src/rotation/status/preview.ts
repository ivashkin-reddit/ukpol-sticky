import { getPin, renderTitle, renderEndNote, fingerprint, THREAD_LIMITS } from "../../configuration/index.js";
import type { ThreadConfig } from "../../configuration/index.js";
import { MAX_HIGHLIGHTS, slotOf } from "../../highlights/index.js";
import type { Highlight } from "../../highlights/index.js";
import { rotationSlot } from "../domain/pinRules.js";
import { findDueAction, findDueTime } from "../domain/rotationRules.js";
import type { ManagedPost, RotationPorts } from "../ports.js";
import { heldUntil } from "../publication/publicationWindow.js";
import { triggersOf } from "../triggers.js";

const PREVIEW_COUNT = 3;
const MINUTE_LENGTH = 16;
export function upcoming(config: ThreadConfig, from: Date, count = PREVIEW_COUNT): readonly string[] {
    const next = findDueTime(from, triggersOf(config));
    if (next === undefined || count < 1) {
        return [];
    }
    const at = `${next.at.toISOString().replace("T", " ").slice(0, MINUTE_LENGTH)} UTC`;
    return next.ends ? [`Ends ${at}`] : [`Rotates ${at}`, ...upcoming(config, next.at, count - 1)];
}
function describePin(config: ThreadConfig, ids: readonly string[], live: string | undefined): string {
    const old = live === undefined ? undefined : slotOf(ids, live);
    const slot = rotationSlot(getPin(config), old);
    if (slot === undefined) {
        return "No pin requested.";
    }
    if (old === undefined && ids.length >= MAX_HIGHLIGHTS) {
        return `Slot ${String(slot)} requested. All six highlights are occupied. Automatic replacement waits for room to pin. Check the highlights before proceeding.`;
    }
    const occupied = ids[slot - 1];
    return `Requested slot ${String(slot)}. ${
        occupied === undefined || occupied === live
            ? "Reddit may close gaps."
            : `${occupied} is there now and may move.`
    }`;
}
function effect(post: ManagedPost | undefined, action: string | undefined, custom: boolean): string {
    if (post === undefined) {
        return "Publish the first post on the next refresh.";
    }
    if (action === "end") {
        return `End ${post.id} immediately without a replacement.`;
    }
    if (action === "rotate") {
        return `Replace ${post.id} on the next refresh.`;
    }
    return `Keep ${post.id} and its title. ${
        custom ? "Its custom text stays in place." : "Apply the saved body and any pin change."
    }`;
}
export interface Preview {
    readonly token: string;
    readonly text: string;
}
interface Facts {
    readonly post: ManagedPost | undefined;
    readonly pins: readonly string[];
    readonly held: Date | undefined;
    readonly custom: boolean;
    readonly now: Date;
}
function describe(config: ThreadConfig, facts: Facts): Preview {
    const { post, now, pins, held, custom } = facts;
    const action = post === undefined ? undefined : findDueAction(post, triggersOf(config), now.getTime())?.kind;
    const from = action === undefined && post !== undefined ? post.createdAt : now;
    const dates = action === "end" ? [] : upcoming(config, from);
    const title = renderTitle(config.title, now);
    const cap =
        config.maxComments == null ? "" : `A cap of ${String(config.maxComments)} comments can trigger this earlier.`;
    const lines = [
        effect(post, action, custom),
        held === undefined ? "" : `Automatic posting held until ${held.toISOString()}.`,
        describePin(config, pins, post?.id),
        `Title if published now (${String(THREAD_LIMITS.title - title.length)} characters left) — ${title}`,
        ...dates,
        cap,
        config.lockOnRefresh === true
            ? "Lock the outgoing post on rotation."
            : "Leave the outgoing post unlocked on rotation.",
        `Body\n${config.body}`,
        `End note example\n${renderEndNote(config.endNote ?? "None", { title, permalink: "<next-post-url>" })}`,
        `Final note\n${config.finalNote ?? "None"}`,
    ];
    return {
        text: lines.filter(Boolean).join("\n"),
        token: fingerprint([
            config,
            post?.id,
            custom,
            pins,
            action,
            title,
            held?.toISOString(),
            config.ageLimit == null ? dates : undefined,
        ]),
    };
}
export async function preview(config: ThreadConfig, ports: RotationPorts): Promise<Preview> {
    const id = await ports.livePosts.get(config.name);
    const pins = (await ports.highlights.list()).map((item: Highlight): string => item.postId);
    const post = id === undefined ? undefined : await ports.posts.get(id);
    const custom = id !== undefined && (await ports.livePosts.getOwnText(id)) !== undefined;
    return describe(config, {
        post,
        pins,
        held: await heldUntil(config.name, ports),
        custom,
        now: new Date(ports.now()),
    });
}
