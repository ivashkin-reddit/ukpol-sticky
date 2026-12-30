import { getPin, renderTitle, renderEndNote, fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import { MAX_HIGHLIGHTS, slotOf } from "../../../highlights/index.js";
import type { Highlight } from "../../../highlights/index.js";
import { rotationSlot } from "../../domain/pinRules.js";
import { findDueAction, findDueTime } from "../../domain/rotationRules.js";
import type { DueTime, DueAction } from "../../domain/rotationRules.js";
import type { ManagedPost, PostReader, RotationPorts } from "../../ports.js";
import { heldUntil } from "../readPublicationWindow.js";
import { triggersOf } from "../triggers.js";

const PREVIEW_COUNT = 3;
const MINUTE_LENGTH = 16;
function upcoming(config: ThreadConfig, from: Date, count = PREVIEW_COUNT): readonly DueTime[] {
    const next = findDueTime(from, triggersOf(config));
    if (next === undefined || count < 1) {
        return [];
    }
    return next.ends ? [next] : [next, ...upcoming(config, next.at, count - 1)];
}

// These minute markers participate in the fingerprints of open confirmation forms.
function scheduledMinute(date: DueTime): string {
    const time = date.at.toISOString().replace("T", " ").slice(0, MINUTE_LENGTH);
    return `${date.ends ? "Ends" : "Rotates"} ${time} UTC`;
}

type PinEffect =
    | Readonly<{ kind: "none" }>
    | Readonly<{ kind: "full"; slot: number }>
    | Readonly<{ kind: "requested"; slot: number; occupant: string | undefined }>;
type Effect =
    | Readonly<{ kind: "publish" }>
    | Readonly<{ kind: "end" | "rotate"; id: string }>
    | Readonly<{ kind: "keep"; id: string; custom: boolean }>;

function pinEffect(config: ThreadConfig, ids: readonly string[], live: string | undefined): PinEffect {
    const old = live === undefined ? undefined : slotOf(ids, live);
    const slot = rotationSlot(getPin(config), old);
    if (slot === undefined) {
        return { kind: "none" };
    }
    if (old === undefined && ids.length >= MAX_HIGHLIGHTS) {
        return { kind: "full", slot };
    }
    const occupied = ids[slot - 1];
    return { kind: "requested", slot, occupant: occupied === live ? undefined : occupied };
}
function postEffect(id: string | undefined, action: DueAction["kind"] | undefined, custom: boolean): Effect {
    if (id === undefined) {
        return { kind: "publish" };
    }
    return action === undefined ? { kind: "keep", id, custom } : { kind: action, id };
}
export interface Preview {
    readonly token: string;
    readonly effect: Effect;
    readonly pin: PinEffect;
    readonly title: string;
    readonly dates: readonly DueTime[];
    readonly held: Date | undefined;
    readonly cap: number | undefined;
    readonly lock: boolean;
    readonly body: string;
    readonly endNote: string | undefined;
    readonly finalNote: string | undefined;
}
interface Facts {
    readonly post: Pick<ManagedPost, PreviewFields> | undefined;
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
    return {
        effect: postEffect(post?.id, action, custom),
        pin: pinEffect(config, pins, post?.id),
        title,
        dates,
        held,
        cap: config.maxComments ?? undefined,
        lock: config.lockOnRefresh === true,
        body: config.body,
        endNote:
            config.endNote == null ? undefined : renderEndNote(config.endNote, { title, permalink: "<next-post-url>" }),
        finalNote: config.finalNote ?? undefined,
        token: fingerprint([
            config,
            post?.id,
            custom,
            pins,
            action,
            title,
            held?.toISOString(),
            config.ageLimit == null ? dates.map(scheduledMinute) : undefined,
        ]),
    };
}
type PreviewFields = "id" | "createdAt" | "numberOfComments";
interface PreviewPorts {
    readonly now: RotationPorts["now"];
    readonly journal: Pick<RotationPorts["journal"], "window">;
    readonly livePosts: Pick<RotationPorts["livePosts"], "get" | "getOwnText">;
    readonly posts: PostReader<PreviewFields>;
    readonly highlights: Pick<RotationPorts["highlights"], "list">;
}
export async function preview(config: ThreadConfig, ports: PreviewPorts): Promise<Preview> {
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
