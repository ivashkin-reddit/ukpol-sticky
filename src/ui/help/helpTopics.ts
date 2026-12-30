// The help form's topics: short plain-text summaries of the README's sections, for a moderator new to Sticky Manager,
// in the README's order. Each names the section it summarises; the full guide is the README on the app's page in
// Reddit's app directory. A change to what a form does changes its topic here too (AGENTS.md, "Form wording").

/** Where "Open the full guide" goes. A constant: help never navigates anywhere else. */
export const FULL_GUIDE_URL = "https://developers.reddit.com/apps/ukpol-megabot";

/** The Topic choice that navigates to the full guide instead of showing a topic. */
export const FULL_GUIDE = { id: "full-guide", label: "Open the full guide" } as const;

/** The most a topic's text may hold: a topic stays a short read. */
export const MAX_TOPIC_LENGTH = 1500;

export interface HelpTopic {
    readonly id: string;
    readonly label: string;
    /** The topic's paragraphs, in plain text. A paragraph's lines may start with "- " or "1. ". */
    readonly paragraphs: readonly string[];
    /** The README heading this topic summarises. */
    readonly guideSection: string;
}

export const GETTING_STARTED: HelpTopic = {
    id: "getting-started",
    label: "Getting started",
    paragraphs: [
        "Sticky Manager publishes, pins and rotates the subreddit's recurring threads, such as the weekly megathread. Each managed thread has one live post at a time; when it rotates, a new live post replaces it.",
        "In the subreddit's mod menu:\n- Sticky Manager threads: add, change, pause, delete and import threads. It needs the Everything or Posts moderator permission.\n- Sticky Manager status: what each thread is doing, and anything that needs attention.\n- Sticky Manager help: these topics.\nOn each post's mod menu, Pin to slot pins that post into one of the six highlight slots.",
        "Open Sticky Manager threads. Create a draft or choose a template. A draft starts paused and unpinned. Check Mod Tools for competing posts before confirming a start. Import can restore saved settings from the mod-only stickymgr/backup page.",
        "Old.reddit shows no app menus: use new Reddit or the Reddit apps.",
    ],
    guideSection: "Getting started",
};

const ROTATION: HelpTopic = {
    id: "rotation",
    label: "How rotation works",
    paragraphs: [
        "A live post rotates when its scheduled time arrives or when it reaches its comment cap, whichever comes first. A thread set to Only at the comment cap rotates only when it fills.",
        "Sticky Manager publishes, records and distinguishes the new post before releasing the old pin. If six other posts are pinned, free a slot so the app can finish the handover. It then adds any end note and locks the old post if requested.",
        "The six-hour rule: a daily post less than six hours old at its scheduled time stays up until the next day's time. This happens after a comment-cap rotation shortly before a scheduled one.",
        "Times are UTC. A saved body or pin reaches the live post within seconds; a new title shows from the next rotation, as Reddit can't change titles.",
        "After three automatic posts in 15 minutes the thread waits. Status shows the scheduled recheck or flags a missing or overdue one. The hourly check repairs it. A confirmed Rotate now bypasses this hold once. An uncertain post or note needs a moderator to check Reddit first.",
    ],
    guideSection: "How it works",
};

export const MANAGING_THREADS: HelpTopic = {
    id: "managing-threads",
    label: "Managing threads",
    paragraphs: [
        "Sticky Manager threads lists every thread with its state, schedule and pin. Choose a thread to edit, or start with a template or an unsaved copy. Pause all running threads stops new posts. Check the list for unfinished work before confirming. Resume each thread separately.",
        "A thread's form shows its live post, then its settings. Change any of them, then choose under Then what Continue does:\n- Preview changes without saving shows the title, post, notes, UTC dates and pin effects.\n- Save applies the settings. A start or resume asks for confirmation.\n- Save, then open the text form: saves, then opens the body, end note and final note.\n- Save, then open this live post's text form: saves, then opens the current live post's text alone.\n- Save and pause, or Save and resume; Save and sunset, or Save and cancel the sunset; Save and start again, for an ended thread.\n- Rotate now…, End now… and Delete… (asks first): each opens a form that asks before doing anything.",
        "If another moderator changed the thread while your form was open, it comes back showing their change with yours kept, and shows who changed it and when if available. Check the fields, then preview again or save. A later edit can bring the form back for another review. Look beside a field for any problem.",
    ],
    guideSection: "Managing threads",
};

const SETTINGS: HelpTopic = {
    id: "settings",
    label: "A thread's settings",
    paragraphs: [
        "Title: up to 300 characters. {{date d MMMM yyyy}} becomes the date the post is published. A new title shows from the next rotation.",
        "Choose Daily, a weekday, Monthly, Only at the comment cap or One-off. For Monthly enter 1–31, last, or an ordinal weekday such as first-monday or last-sunday. Short months use their last day. An early rotation keeps the next calendar date.",
        "Post time (UTC): the scheduled time, HH:mm, 24-hour. 16:00 UTC is 4pm in winter and 5pm in British Summer Time.",
        "Comment cap: the live post rotates when it has this many comments, whatever its schedule. A one-off thread ends at it instead. Age limit (hours): a one-off thread ends this many hours after its live post appears. Reddit shows an empty number as 0, which means none.",
        "Pin: Not pinned; Same slot as the last live post (each new live post takes the slot the last one held); or Slot 1 to 6. Slots 1 and 2 are old.reddit's stickies, and each slot holds one thread. A saved pin moves the live post at once. Paused and ended threads reserve their slots. Set a thread to Not pinned to free its slot.",
        "Lock the old post when it rotates: locks each live post as it is replaced, so discussion moves to the new one.",
    ],
    guideSection: "A thread's settings",
};

const TEXT: HelpTopic = {
    id: "text",
    label: "Text, end notes and own text",
    paragraphs: [
        "Body: the text of the live post now and of every later post, up to 40,000 characters. A saved body reaches the live post within seconds.",
        "End note: up to 10,000 characters, posted as a pinned comment on each live post as it rotates. {{new post}} in it becomes a link to the new live post. Final note: pinned on the live post when the thread ends, instead.",
        "One live post's own text: on the thread's form, Save, then open this live post's text form changes the current live post only, exactly as written ({{date …}} is not filled in). Refreshes keep your edit until rotation. After 30 days the edit time stays visible without your username. If you change the body, choose whether to apply it now or at the next rotation.",
    ],
    guideSection: "A thread's text",
};

const PAUSING: HelpTopic = {
    id: "pausing",
    label: "Pausing, resuming and deleting",
    paragraphs: [
        "Running: Sticky Manager refreshes and rotates the thread. At most 10 threads run at once.",
        "Paused threads stop rotating and keep any slot reservation. A handover or ending already under way can still finish. Check Status for the next retry. Saved changes apply when the thread resumes.",
        "Resuming refreshes the thread at once, which rotates it if its time has passed.",
        "Delete removes the settings and releases any slot reservation. It leaves Reddit posts, pins and locks alone. To close a live post too, choose to end it first. Deletion waits for the ending to finish. If someone edits the thread or the live post changes, reopen the thread and review it again. A thread added later under the same name starts with a new post. To undo a deletion, Import the backup revision from before it.",
    ],
    guideSection: "Running, paused, ended and deleted",
};

const LIFECYCLE: HelpTopic = {
    id: "lifecycle",
    label: "Ending threads, sunsets and one-off threads",
    paragraphs: [
        "Ending a thread retires its live post with no replacement: the post gets the thread's final note as a pinned comment, if it has one, and is unpinned and locked. The thread stays listed as ended until you delete it or choose Save and start again.",
        "End now… (asks first), under Then, lets you edit the final note before ending the thread. If the post changes before you confirm, check Status and reopen the thread. A saved ending can finish on the next refresh.",
        "Save and sunset makes a recurring thread end at its next rotation instead of rotating. Save and cancel the sunset takes that back.",
        "A One-off thread has one live post, which ends at its age limit or its comment cap, whichever comes first.",
        "Rotate now… (asks first) replaces a running thread's live post straight away, as a scheduled rotation would.",
    ],
    guideSection: "Ending threads, sunsets and one-off threads",
};

const IMPORTING: HelpTopic = {
    id: "importing",
    label: "Import and the backup page",
    paragraphs: [
        "Sticky Manager updates the mod-only wiki page stickymgr/backup in the background. The page setup revision has no settings. Choose a saved backup instead. Quick saves can share a revision. Check Status for backup lag.",
        "Use one YAML document per thread. Blank documents are skipped. A value like false on its own stops the whole import. Use enabled: false to pause a thread.",
        "Import thread configs, under Open on Sticky Manager threads, replaces every thread at once:\n1. Source: one of the backup page's last 25 revisions, or YAML pasted below. Choosing a revision undoes every change after it.\n2. Show what would change shows additions, monthly rules, edits, deletions, pauses, resumes and restarts.\n3. Replace all thread configs makes the change.",
        "If Sticky Manager can't read its stored threads, choose a known-good backup with at least one thread. After reinstalling, Restore paused creates no posts. Review restarting to confirm new posts separately. Start fresh replaces the backup after confirmation.",
    ],
    guideSection: "The backup page and Import",
};

const STATUS: HelpTopic = {
    id: "status",
    label: "The status",
    paragraphs: [
        "Sticky Manager status shows any moderator, without changing anything:\n- a summary, and how many threads run, are paused and have ended;\n- whether the backup page is up to date;\n- the five latest changes, with who and when;\n- each thread: its live post, comments against its cap, monthly rule if set, next and last refresh, and anything that needs attention.",
        "Safe retries usually run within 15 minutes. If Status says Check Reddit, open Threads and select the affected review. Check the app account, time and parent post. Attach only a verified full post or comment ID. Allow one retry only if nothing appeared. Cancel if unsure.",
        "To go to a thread's live post, choose it under Open a live post and press Open. Leave it empty to reload the status.",
    ],
    guideSection: "Status",
};

const PINS: HelpTopic = {
    id: "pins",
    label: "Pins, slots and Pin to slot",
    paragraphs: [
        "Reddit keeps up to six pinned posts, the subreddit's highlights, in slots 1 to 6. Old.reddit shows slots 1 and 2 as its two stickies.",
        "Same slot as the last live post follows the previous pin. When resuming an old rotation, Sticky Manager keeps a replacement that's already pinned in place. If neither post has a slot, it pins last.",
        "Pin to slot, on any post's mod menu, pins that post into the slot you choose, with a label (Megathread, Announcement, Event or None), or unpins it. A thread's live post moved this way returns to the thread's slot at its next rotation.",
        "When all six slots are taken, pinning another post makes Reddit unpin one. The form names it, and won't save until you choose to unpin it to make room, or keep it pinned and pin nothing.",
        "If two threads need the highlights at once, Sticky Manager checks the second one again automatically. If Pin to slot says the highlights are changing, reopen it in a minute and check the order before saving.",
        "Pin to slot needs the Everything or Posts permission. Each pin change is recorded, and the status shows the latest.",
    ],
    guideSection: "Pin to slot",
};

const ALERTS: HelpTopic = {
    id: "alerts",
    label: "Moderator alerts",
    paragraphs: [
        "Sticky Manager tells moderators about problems by modmail, once per problem. The common ones:\n- Could not refresh a thread. Read Status for a retry time or a request to check Reddit.\n- Could not update its backup page: the threads are saved; it retries every hour.\n- Cannot read its stored thread configs: open Sticky Manager threads and Import a non-empty backup.\n- Running more than 10 managed threads: pause or delete threads until 10 run.\n- Unpinned a post to pin a thread: pin it again with Pin to slot if it should stay.\n- Skipped edit to stickymgr/config. A delayed wiki edit can’t replace newer settings. Review it in wiki history and make any changes in Sticky Manager threads.",
        "Each alert says what happened and what to do.",
    ],
    guideSection: "Moderator alerts",
};

/** Every topic, in the README's order. */
export const HELP_TOPICS: readonly HelpTopic[] = [
    GETTING_STARTED,
    ROTATION,
    MANAGING_THREADS,
    SETTINGS,
    TEXT,
    PAUSING,
    LIFECYCLE,
    IMPORTING,
    STATUS,
    PINS,
    ALERTS,
];

/** The topic's text as the help form shows it: its paragraphs, then where the full guide says more. */
export function topicText(topic: HelpTopic): string {
    return [...topic.paragraphs, `More in the full guide: ${topic.guideSection}.`].join("\n\n");
}

/** The topic with `id`; undefined for any other value, the full guide's included. */
export function findTopic(id: string | undefined): HelpTopic | undefined {
    return HELP_TOPICS.find((topic: HelpTopic): boolean => topic.id === id);
}
