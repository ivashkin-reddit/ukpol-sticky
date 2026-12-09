// The lifecycle actions' wording, in CONTEXT.md's terms: what End now and Rotate now did.

/** After End now, saying whether it had a live post to end. */
export function endedToast(configName: string, livePostEnded: boolean): string {
    return livePostEnded ? `Ended ${configName}: its live post is unpinned and locked.` : `Ended ${configName}.`;
}

/** After End now, when a refresh under way takes on the live post. */
export function endingLaterToast(configName: string): string {
    return `Ended ${configName}; its live post is being finished now.`;
}

/** After End now, when ending the live post failed: the refresh's retry finishes it. */
export function endingFailedToast(configName: string): string {
    return `Ended ${configName}; the next refresh finishes its live post.`;
}

export function rotatedNowToast(configName: string, title: string): string {
    return `Rotated ${configName}: its new live post "${title}" is up.`;
}

export function rotateChangedToast(configName: string): string {
    return `${configName}'s live post changed since the form opened; nothing was rotated.`;
}

export function rotateBusyToast(configName: string): string {
    return `${configName} is being refreshed now; nothing was rotated. Try again in a minute.`;
}

export function notRunningToast(configName: string): string {
    return `${configName} is not running, so it cannot rotate now.`;
}

export function rotateFailedToast(configName: string): string {
    return `Could not finish rotating ${configName}; the next refresh finishes it.`;
}

export function keptLivePostToast(configName: string): string {
    return `Kept ${configName}'s live post.`;
}
