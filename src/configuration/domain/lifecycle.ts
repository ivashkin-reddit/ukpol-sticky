import { isOneOff, lifecycleOf } from "./threadConfig.js";
import type { ThreadConfig, ThreadSettings } from "./threadConfig.js";

export const THREAD_INTENTS = {
    save: "save",
    preview: "preview",
    saveThenText: "save-text",
    saveThenLivePostText: "save-live-post-text",
    saveAndPause: "save-pause",
    saveAndResume: "save-resume",
    saveAndSunset: "save-sunset",
    saveAndCancelSunset: "save-cancel-sunset",
    saveAndStartAgain: "save-start-again",
    rotateNow: "rotate-now",
    endNow: "end-now",
    delete: "delete",
} as const;

// The thread form's Then: which choices each state of a thread offers, and what a saving choice does to its lifecycle.
// The form offers exactly offeredIntents and the handler takes no other, so a form opened before the thread changed, or a
// submission made by hand, cannot do what the thread's state does not allow (INVARIANTS.md, "Untrusted input").

/** A Then choice's value, as the form submits it. */
export type ThreadIntent = (typeof THREAD_INTENTS)[keyof typeof THREAD_INTENTS];

/**
 * The Then choices a thread offers, in the form's order, by its lifecycle. An ended thread can only be saved, started
 * again or deleted. A running or paused one can be paused or resumed, given a sunset or have it cancelled (unless it is
 * a one-off thread), ended or deleted. A live post adds its own text form and, for a running recurring thread, Rotate
 * now.
 */
export function offeredIntents(config: ThreadConfig, hasLivePost: boolean): readonly ThreadIntent[] {
    const lifecycle = lifecycleOf(config);
    if (lifecycle === "ended") {
        return [
            THREAD_INTENTS.save,
            THREAD_INTENTS.preview,
            THREAD_INTENTS.saveThenText,
            THREAD_INTENTS.saveAndStartAgain,
            THREAD_INTENTS.delete,
        ];
    }

    const recurring = !isOneOff(config);
    const running = lifecycle === "running";
    return [
        THREAD_INTENTS.save,
        THREAD_INTENTS.preview,
        THREAD_INTENTS.saveThenText,
        ...(hasLivePost ? [THREAD_INTENTS.saveThenLivePostText] : []),
        running ? THREAD_INTENTS.saveAndPause : THREAD_INTENTS.saveAndResume,
        ...(recurring
            ? [config.sunset === true ? THREAD_INTENTS.saveAndCancelSunset : THREAD_INTENTS.saveAndSunset]
            : []),
        ...(running && recurring && hasLivePost ? [THREAD_INTENTS.rotateNow] : []),
        THREAD_INTENTS.endNow,
        THREAD_INTENTS.delete,
    ];
}

type Lifecycle = Pick<ThreadSettings, "enabled" | "ended" | "sunset">;

/**
 * Whether the thread runs after the save, and its lifecycle marks: Then decides a pause, resume, sunset or start again;
 * otherwise they stay as stored. The edit rebuilds the thread config from the settings it carries, so the marks are
 * always given.
 */
export function lifecycleAfter(then: ThreadIntent, current: ThreadConfig): Lifecycle {
    const ended = current.ended === true ? { ended: true } : {};
    const stored: Lifecycle = {
        enabled: current.enabled,
        ...ended,
        ...(current.sunset === true ? { sunset: true } : {}),
    };
    switch (then) {
        case THREAD_INTENTS.saveAndPause:
            return { ...stored, enabled: false };
        case THREAD_INTENTS.saveAndResume:
            return { ...stored, enabled: true };
        case THREAD_INTENTS.saveAndSunset:
            return { ...stored, sunset: true };
        case THREAD_INTENTS.saveAndCancelSunset:
            return { enabled: current.enabled, ...ended };
        case THREAD_INTENTS.saveAndStartAgain:
            return { enabled: true };
        case THREAD_INTENTS.preview:
        case THREAD_INTENTS.save:
        case THREAD_INTENTS.saveThenText:
        case THREAD_INTENTS.saveThenLivePostText:
        case THREAD_INTENTS.rotateNow:
        case THREAD_INTENTS.endNow:
        case THREAD_INTENTS.delete:
            return stored;
    }
}

export function reviewMode(then: ThreadIntent): "save" | "start" | "inspect" {
    if (then === THREAD_INTENTS.preview) {
        return "inspect";
    }
    return then === THREAD_INTENTS.saveAndResume || then === THREAD_INTENTS.saveAndStartAgain ? "start" : "save";
}

/** Whether the thread has ended but its live post is still to end: its ending was interrupted, or left to a refresh. */
function endingUnfinished(config: ThreadConfig, hasLivePost: boolean): boolean {
    return lifecycleOf(config) === "ended" && hasLivePost;
}

/**
 * Whether the delete form offers a plain delete: not to an ended thread whose ending is unfinished, which a plain delete
 * would leave half ended with no thread to finish it. The form's handler takes a plain delete only where this holds.
 */
export function offersPlainDelete(config: ThreadConfig, hasLivePost: boolean): boolean {
    return !endingUnfinished(config, hasLivePost);
}

/** Stale choices go through the change path for conflict and repeat-delivery checks. Live actions verify the post when opened. */
export function chosenIntent(current: ThreadConfig, unchanged: boolean, value: unknown): ThreadIntent | undefined {
    const choices = unchanged ? offeredIntents(current, true) : Object.values(THREAD_INTENTS);
    return choices.find((choice: ThreadIntent): boolean => choice === value);
}
