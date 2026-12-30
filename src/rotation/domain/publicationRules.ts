export const PUBLICATION_PERIOD_MS = 900_000;
export const MAX_POSTS = 3;

interface Publication {
    readonly attempt: string;
    readonly started: number;
}

export interface PublicationWindow {
    readonly held: boolean;
    readonly posts: readonly Publication[];
}

export function recentPublications(state: PublicationWindow, now: number): readonly Publication[] {
    return state.posts.filter((item: Publication): boolean => item.started > now - PUBLICATION_PERIOD_MS);
}

export function publicationDeadline(state: PublicationWindow, now: number): Date | undefined {
    const active = recentPublications(state, now);
    return active.length < MAX_POSTS
        ? undefined
        : new Date(Math.min(...active.map((item: Publication): number => item.started)) + PUBLICATION_PERIOD_MS);
}

/** Replaying a recovered write must not count the same attempt twice. */
export function recordPublication(state: PublicationWindow, post: Publication, now: number): PublicationWindow {
    const others = recentPublications(state, now).filter((item: Publication): boolean => item.attempt !== post.attempt);
    return { posts: [...others, post].slice(-MAX_POSTS), held: false };
}
