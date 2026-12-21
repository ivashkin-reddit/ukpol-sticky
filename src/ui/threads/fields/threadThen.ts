import { isOneOff, lifecycleOf } from "../../../configuration/index.js";
import type { ThreadConfig, ThreadSettings } from "../../../configuration/index.js";
import { THEN } from "./threadFields.js";

// The thread form's Then: which choices each state of a thread offers, and what a saving choice does to its lifecycle.
// The form offers exactly thenChoices and the handler takes no other, so a form opened before the thread changed, or a
// submission made by hand, cannot do what the thread's state does not allow (INVARIANTS.md, "Untrusted input").

/** A Then choice's value, as the form submits it. */
export type Then = (typeof THEN)[keyof typeof THEN];

/**
 * The Then choices a thread offers, in the form's order, by its lifecycle. An ended thread can only be saved, started
 * again or deleted. A running or paused one can be paused or resumed, given a sunset or have it cancelled (unless it is
 * a one-off thread), ended or deleted. A live post adds its own text form and, for a running recurring thread, Rotate
 * now.
 */
export function thenChoices(config: ThreadConfig, hasLivePost: boolean): readonly Then[] {
    const lifecycle = lifecycleOf(config);
    if (lifecycle === "ended") {
        return [THEN.save, THEN.preview, THEN.saveThenText, THEN.saveAndStartAgain, THEN.delete];
    }

    const recurring = !isOneOff(config);
    const running = lifecycle === "running";
    return [
        THEN.save,
        THEN.preview,
        THEN.saveThenText,
        ...(hasLivePost ? [THEN.saveThenLivePostText] : []),
        running ? THEN.saveAndPause : THEN.saveAndResume,
        ...(recurring ? [config.sunset === true ? THEN.saveAndCancelSunset : THEN.saveAndSunset] : []),
        ...(running && recurring && hasLivePost ? [THEN.rotateNow] : []),
        THEN.endNow,
        THEN.delete,
    ];
}

type Lifecycle = Pick<ThreadSettings, "enabled" | "ended" | "sunset">;

/**
 * Whether the thread runs after the save, and its lifecycle marks: Then decides a pause, resume, sunset or start again;
 * otherwise they stay as stored. The edit rebuilds the thread config from the settings it carries, so the marks are
 * always given.
 */
export function lifecycleAfter(then: Then, current: ThreadConfig): Lifecycle {
    const ended = current.ended === true ? { ended: true } : {};
    const stored: Lifecycle = {
        enabled: current.enabled,
        ...ended,
        ...(current.sunset === true ? { sunset: true } : {}),
    };
    switch (then) {
        case THEN.saveAndPause:
            return { ...stored, enabled: false };
        case THEN.saveAndResume:
            return { ...stored, enabled: true };
        case THEN.saveAndSunset:
            return { ...stored, sunset: true };
        case THEN.saveAndCancelSunset:
            return { enabled: current.enabled, ...ended };
        case THEN.saveAndStartAgain:
            return { enabled: true };
        case THEN.preview:
        case THEN.save:
        case THEN.saveThenText:
        case THEN.saveThenLivePostText:
        case THEN.rotateNow:
        case THEN.endNow:
        case THEN.delete:
            return stored;
    }
}

export function reviewMode(then: Then): "save" | "start" | "inspect" {
    if (then === THEN.preview) {
        return "inspect";
    }
    return then === THEN.saveAndResume || then === THEN.saveAndStartAgain ? "start" : "save";
}
