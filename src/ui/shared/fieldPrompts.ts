import { AGE_LIMIT_HOURS, LISTED_REVISIONS, MAX_RUNNING, THREAD_LIMITS } from "../../configuration/views.js";

// The standing help beside each field and choice a moderator fills in, written for a moderator new to Sticky Manager:
// what the field does, and what saving it changes, in at most three short sentences. A problem, or another moderator's
// change, replaces it beside its field. A change to what a form does changes its prompts here, its help topic
// (helpTopics.ts) and the README together (AGENTS.md, "Form wording").

function upTo(limit: number): string {
    return `Up to ${limit.toLocaleString("en")} characters`;
}

const OLD_REDDIT_STICKIES = "Slots 1 and 2 are old.reddit's stickies.";

/** The threads forms' prompts, by the field or choice they sit beside. */
export const THREAD_PROMPTS = {
    open: "The Open button opens what you choose: a thread's form, the add form, the import form, or help.",
    title: `${upTo(THREAD_LIMITS.title)}. {{date …}} becomes the date, e.g. {{date d MMMM yyyy}}. Reddit can't change titles, so a new title shows from the next rotation.`,
    // Reddit shows a number field left empty as 0, and submits it so: the cap's and age limit's help name 0 as none.
    frequency:
        "When the live post rotates by time, at the post time. Every recurring thread also rotates at its comment cap. A one-off thread's live post is never replaced: it ends at its age limit or comment cap.",
    postTime:
        "HH:mm, 24-hour, in UTC: 16:00 is 4pm in winter and 5pm in British Summer Time. Ignored for Only at the comment cap and One-off.",
    maxComments:
        "The live post rotates when it has this many comments. A one-off thread ends at it instead, and may leave it at 0, for none, if it has an age limit.",
    ageLimit: `One-off threads only: the thread ends this many hours after its live post appears, ${String(AGE_LIMIT_HOURS.min)} to ${String(AGE_LIMIT_HOURS.max)}. Leave it at 0, for none, to end only at the comment cap. Ignored for other frequencies.`,
    pin: `Where the live post is pinned among the subreddit's six highlights. ${OLD_REDDIT_STICKIES} Same slot as the last live post keeps the slot it holds, even one set with Pin to slot. Paused and ended threads reserve their slots. Choose Not pinned on the other thread to free its slot.`,
    lockOnRefresh: "Locks each live post as it is replaced, so discussion moves to the new one.",
    then: "Preview saves nothing. Starting, resuming and choices marked asks first require confirmation. The text choices save settings before opening the next form.",
    body: `The text of the live post now and of every later post. ${upTo(THREAD_LIMITS.body)}.`,
    endNote: `${upTo(THREAD_LIMITS.endNote)}, posted on each live post as it rotates. {{new post}} becomes a link to the new live post.`,
    finalNote: `The comment pinned on the live post when the thread ends: by End now, a sunset, or a one-off's limit. Leave it empty for none; ending still unpins and locks the post. ${upTo(THREAD_LIMITS.finalNote)}.`,
    name: `${upTo(THREAD_LIMITS.name)}. Fixed once created.`,
    start: `Paused saves a draft. Running opens a review first. Confirming can publish within seconds. At most ${String(MAX_RUNNING)} threads run at once.`,
    endConfirm:
        "If the thread rotates, reopen it to confirm. A saved ending can finish on the next refresh. Keep changes nothing.",
    confirm: "Continue does what you choose. Keep changes nothing.",
    deleteConfirm:
        "Ending first posts the final note if set, then unpins and locks the post. An unfinished ending, a rotation or another edit stops deletion. Keep changes nothing.",
    ownText: "Asked only when the body changes.",
    text: `${upTo(THREAD_LIMITS.body)}, saved as written: {{date …}} is not filled in.`,
    source: `The text pasted below, or one of the backup page's last ${String(LISTED_REVISIONS)} revisions, each named after the change it followed. Choosing a revision undoes every change after it.`,
    importYaml: "YAML in the backup page's format. Ignored when a revision is chosen.",
    summaryYaml: "Edit it, then choose Show what would change again.",
    next: "Replace all thread configs makes the list exactly as summarised. Show what would change again reads the source again, with your edits.",
} as const;

/** Pin to slot's prompts. */
export const PIN_PROMPTS = {
    post: "The post you opened Pin to slot on.",
    slot: `${OLD_REDDIT_STICKIES} Not pinned unpins the post.`,
    label: "The label new Reddit and the apps show on the highlight.",
} as const;

/** The status's one choice. */
export const STATUS_PROMPTS = { livePost: "Leave this empty to reload the status." } as const;

/** The help form's one choice. */
export const HELP_PROMPTS = { topic: "Show opens the topic you choose." } as const;
