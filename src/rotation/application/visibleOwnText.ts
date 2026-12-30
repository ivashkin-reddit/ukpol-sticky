import { oldestKept } from "../../changes/index.js";
import type { OwnTextRecord } from "../ports.js";

// An edit still protects the live post after its editor's name expires. A busy thread can
// postpone the hourly storage cleanup, so apply the same deadline whenever we use the marker.
export function visibleOwnText(edit: OwnTextRecord | undefined, now: Date): OwnTextRecord | undefined {
    return edit === undefined || edit.at >= oldestKept(now) ? edit : { ...edit, moderator: "" };
}
