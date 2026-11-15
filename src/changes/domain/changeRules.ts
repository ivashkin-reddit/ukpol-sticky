import { subDays } from "date-fns";

// The change history keeps the changes made through the app: the last 50, none older than 90 days.

export const KEPT_CHANGES = 50;
export const KEPT_DAYS = 90;
/** Reddit's limit on a post title: a change keeps no more of one. */
const MAX_TITLE = 300;

/** A post as a change names it: its ID, and its title when the change was made. */
export interface PostRef {
    readonly id: string;
    readonly title: string;
}

export type PinAction = "moved" | "pinned" | "relabelled" | "unpinned";

/** A moderator's "Pin to slot" that changed the highlights. */
export interface PinChange {
    readonly kind: "pin";
    readonly at: Date;
    readonly moderator: string;
    readonly action: PinAction;
    readonly post: PostRef;
    /** Undefined when the post was not pinned. */
    readonly fromSlot: number | undefined;
    /** Undefined when the post was unpinned. */
    readonly toSlot: number | undefined;
    /** The label's name as moderators see it, such as "Megathread"; undefined for none. */
    readonly label: string | undefined;
    /** The post Reddit unpinned to make room, if any. */
    readonly unpinned: PostRef | undefined;
}

export type ThreadAction = "added" | "changed" | "deleted" | "paused" | "resumed";

/** One setting of a thread config before and after a change, shortened for the history; undefined when unset. */
export interface FieldChange {
    /** The thread config field, such as "title" or "maxComments". */
    readonly field: string;
    readonly before: string | undefined;
    readonly after: string | undefined;
}

/** A moderator's change to one thread config from the threads forms. */
export interface ThreadEntry {
    readonly kind: "thread";
    readonly at: Date;
    readonly moderator: string;
    readonly action: ThreadAction;
    readonly configName: string;
    readonly fields: readonly FieldChange[];
}

/** Where a replacement of the whole list came from. */
export type ReplaceSource = "configPage" | "import" | "restore";

/** The whole list replaced: by an import, a restore from the backup page, or the config page's last revision. */
export interface ReplaceEntry {
    readonly kind: "replace";
    readonly at: Date;
    /** Undefined when Sticky Manager made it, as a restore and the upgrade do. */
    readonly moderator: string | undefined;
    readonly source: ReplaceSource;
    /** The wiki revision it came from, if any. */
    readonly revisionId: string | undefined;
    readonly added: readonly string[];
    readonly changed: readonly string[];
    readonly deleted: readonly string[];
    readonly paused: readonly string[];
    readonly resumed: readonly string[];
}

/** The thread configs moved off stickymgr/config, at the 2.0.0 upgrade. */
export interface MoveEntry {
    readonly kind: "move";
    readonly at: Date;
    /** The config page revision the move took the thread configs from, if it took any. */
    readonly revisionId: string | undefined;
}

/** A moderator's own text set on a thread config's live post. */
export interface OwnTextEntry {
    readonly kind: "ownText";
    readonly at: Date;
    readonly moderator: string;
    readonly configName: string;
    readonly post: PostRef;
    readonly lengthBefore: number;
    readonly lengthAfter: number;
}

/** A change made through the app. Sub-project 6 adds kinds. */
export type Change = MoveEntry | OwnTextEntry | PinChange | ReplaceEntry | ThreadEntry;

/** The earliest time a kept change can have, as of `now`. */
export function oldestKept(now: Date): Date {
    return subDays(now, KEPT_DAYS);
}

/** `changes`' latest `count` still kept as of `now`, newest first. */
export function latestKept(changes: readonly Change[], now: Date, count: number): Change[] {
    const cutoff = oldestKept(now).getTime();
    return changes
        .filter((change: Change): boolean => change.at.getTime() >= cutoff)
        .toSorted((first: Change, second: Change): number => second.at.getTime() - first.at.getTime())
        .slice(0, Math.min(count, KEPT_CHANGES));
}

/** Whether `change` names the thread config: a thread entry or own text for it, or a replacement listing it. */
function namesThreadConfig(change: Change, configName: string): boolean {
    switch (change.kind) {
        case "thread":
        case "ownText":
            return change.configName === configName;
        case "replace":
            return [change.added, change.changed, change.deleted, change.paused, change.resumed].some(
                (names: readonly string[]): boolean => names.includes(configName),
            );
        case "move":
        case "pin":
            return false;
    }
}

/** The newest change naming the thread config, for "who changed it since you opened it"; undefined when none is kept. */
export function lastChangeOf(configName: string, changes: readonly Change[]): Change | undefined {
    return changes
        .filter((change: Change): boolean => namesThreadConfig(change, configName))
        .toSorted((first: Change, second: Change): number => second.at.getTime() - first.at.getTime())[0];
}

/** A replacement's groups in one line, leaving out empty ones: "added a, b; deleted c"; empty when it changed none. */
export function describeReplaceGroups(
    entry: Pick<ReplaceEntry, "added" | "changed" | "deleted" | "paused" | "resumed">,
): string {
    const groups: readonly (readonly [string, readonly string[]])[] = [
        ["added", entry.added],
        ["changed", entry.changed],
        ["deleted", entry.deleted],
        ["paused", entry.paused],
        ["resumed", entry.resumed],
    ];
    return groups
        .filter(([, names]: readonly [string, readonly string[]]): boolean => names.length > 0)
        .map(([what, names]: readonly [string, readonly string[]]): string => `${what} ${names.join(", ")}`)
        .join("; ");
}

/** A title as a change keeps it: whole up to Reddit's 300 characters, cut with an ellipsis beyond. */
export function keptTitle(title: string): string {
    return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title;
}
