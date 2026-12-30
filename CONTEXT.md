# Sticky Manager vocabulary

Sticky Manager has one bounded context, **managed threads**. Use these names consistently in code, forms, logs and modmail. The [moderator guide](README.md) explains the controls. The [capability map](CONTRIBUTING.md#import-directions) shows who owns each decision. The [invariants](INVARIANTS.md) link those decisions to tests.

## Follow one discussion

Suppose `weekly-chat` is set to run on Sundays. A moderator changes this week’s wording, moves the post to slot 2 and then sets a sunset. There is still one **managed thread**, one **thread config** and one **live post**. The wording belongs to this post, the move affects the current highlights, and the sunset changes what the app will do next.

| Term               | Meaning                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Managed thread** | A discussion the app manages under one name. It may span many Reddit posts or just one. “Megathread” is a possible title.                    |
| **Thread config**  | The saved settings and templates for that name. A different name identifies a different thread, even if the title is identical.              |
| **Live post**      | The Reddit post currently serving the thread. A new thread may be waiting for its first post. A retired post can still be visible on Reddit. |
| **Body**           | The reusable text for the live post and its successors.                                                                                      |
| **Own text**       | Text saved for one post. Reddit holds the text. The post ID and edit time still protect it after the editor’s name expires.                  |
| **Date token**     | The `{{date …}}` expression in the title, formatted at publication. A change to the title takes effect on a later post.                      |

A **live mapping** pairs the thread name with the current Reddit post ID. A **post snapshot** describes what Reddit returned for an ID at the time of a read. A **thread lock** lets one operation at a time change a managed post. A moderator can have an older snapshot open while a rotation changes the mapping.

## State and triggers

[`lifecycleOf`](src/configuration/domain/threadConfig.ts) derives three states. Deletion removes a thread config. A sunset is a setting on a recurring thread.

| State       | Stored fields                          | What the app does                                                                               |
| ----------- | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Running** | `enabled: true`, no true `ended` flag  | Keeps the live post current. A running thread counts towards ten even while waiting for a post. |
| **Paused**  | `enabled: false`, no true `ended` flag | Keeps settings and any live post. Ordinary refreshes stop. Recorded work can still finish.      |
| **Ended**   | `ended: true` with `enabled: false`    | Finishes retiring the last post and retains the settings. Starting again makes a fresh post.    |

Say **running**, **paused** and **ended** to moderators. Keep `enabled` for the actual field. An ended thread can still have an unfinished ending. A [lifecycle choice](src/configuration/domain/lifecycle.ts) is the action requested on a form. The current state determines which choices are available.

- A **monthly rule** identifies the calendar day or ordinal weekday. It survives short months and early replacements. A **schedule** pairs a daily, weekly or monthly frequency with a UTC post time. It determines replacement times. A running thread can publish its first post immediately.
- A **comment cap** is the threshold for replacing or ending the live post. A recurring thread always has a cap and may have no schedule.
- A **sunset** turns the next automatic rotation trigger into an ending. It can be cancelled. A manual **Rotate now** carries the sunset forward.
- A **one-off thread** ends when its **age limit** (1–720 whole hours since publication) or comment cap is reached. At least one limit is required. It has no recurring schedule.

## What happens to a post

| Operation      | What it means                                                                                                                                   | What remains                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **Refresh**    | One pass for a thread. It can finish pending work, create, update, rotate or end a post, or leave it alone.                                     | A result and, when needed, a next refresh.                                          |
| **Rotation**   | Publish a replacement for the same managed thread.                                                                                              | A new live post.                                                                    |
| **Handover**   | The work after publication. Distinguish and place the new post, then finish retiring the previous one.                                          | Progress recorded against the posts until the work completes.                       |
| **Retirement** | The treatment of an outgoing post, whether it has a successor or not.                                                                           | The original Reddit post, with the appropriate note, pin and lock state.            |
| **Ending**     | Retire the live post without a successor. A mod can request it or a limit can trigger it.                                                       | An ended thread. Pending work names the specific post, so it can survive a restart. |
| **Deletion**   | Forget the thread config. Plain deletion leaves the Reddit post alone. **End it first** adds a separate, conditional deletion after retirement. | No managed thread under that name once deletion succeeds.                           |

Deleting a **post on Reddit** triggers [cleanup](src/rotation/application/cleanup/deletions.ts) of references to that ID. The thread config remains. A running thread can publish again. Deleting a **thread config** stops management of that discussion.

An **end note** accompanies rotation. `{{new post}}` links to the replacement. A **final note** accompanies ending and has no replacement link. Both are optional distinguished, pinned comments. Locking is optional on rotation and mandatory on ending.

## Highlights and pins

**Highlights** are Reddit’s ordered list of up to six pinned posts. A **slot** is a position in that list. Old Reddit shows the first two as stickies. **Pin** and **unpin** describe actions. `sticky` is the saved field name.

A **highlight transfer** moves a pin from a retiring post to its replacement. A **recorded slot** is the target saved for an unfinished handover. Older records can lack it. All threads in the subreddit share the same ordered list. Sticky Manager takes turns changing it. Reddit moderators and other apps can still change it independently.

A thread’s **pin setting** determines where new posts go. A fixed slot and “same slot as the last live post” are different policies. **Pin to slot** changes a specific post’s position or label. A **displaced post** is the highlight that loses its place when another post enters a full list. Always distinguish the configured slot from the actual slot.

## When publication stops

| Situation             | What happens next                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Publication hold**  | After three automatic posts for one thread in 15 minutes, the fourth waits. When the oldest leaves the window, the app checks what’s due again.                                 |
| **Pending write**     | The app recorded an attempt to submit a post, end note or final note. With a known ID, it can continue the handover or ending. An uncertain result requires **Check Reddit**.   |
| **Check Reddit**      | A moderator with Posts or Everything supplies a result for verification or confirms nothing appeared and allows one retry. A second uncertain result requires another decision. |
| **Waiting for a pin** | The replacement exists. All six slots belong to other posts. The app alerts moderators and retries placement with the same post.                                                |

## Saved changes and recovery

A **draft** is a paused thread config. A template or duplicate starts as unsaved input with no live post, name or slot. A **preview** shows what the proposed settings would do. Rotation supplies [facts](src/rotation/application/status/preview.ts) such as the next dates and the likely effect on the live post. The [form](src/ui/threads/forms/previewText.ts) turns those facts into wording.

A **start review** asks for confirmation before starting, resuming or restarting a thread. Moderation detects this transition from the saved and proposed thread states. Its **review token** ties the proposed settings and preview to the current list, moderator, subreddit and app account. [Moderation](src/moderation/application/reviewStart.ts) checks the review again at confirmation. [Access](src/access/index.ts) decides who can act on each request.

- The **change path** accepts a proposed change, checks the version the moderator saw, plans the result and commits the list with its history entry. A **config problem** explains a rule the proposed settings break.
- A **fingerprint** identifies the contents a form or job saw. A **conflict** means the thread changed while a form was open. A **stale preview** means the reviewed settings, source or circumstances have changed. The settings editor checks a new preview against the version used for its last merge. A **repeated** submission already had its intended effect.
- A **lifecycle confirmation** for End now or Delete identifies both the saved thread version and the live post shown, including when there was no post. A rotation can change the post without changing the saved settings.
- The **applied thread config** records what the last refresh used. Comparing it with the stored settings tells the app when it needs to act on a save.
- The **change history** records actions through Sticky Manager, including who acted, when and why. Automatic endings name the app and the trigger. Status and edit conflicts draw on up to 50 entries from the last 30 days. History and the queue of failed deletion IDs each have a fallback expiry if hourly checks stop. Reddit’s mod log and wiki histories are separate records.
- The **backup page**, `stickymgr/backup`, is a mod-only YAML copy of the whole saved list. A **setup revision** contains just the backup heading. It creates the page before the app sets mod-only access. A saved empty list has a full backup header and closing line. A background write can cover several saves. **Import** is a moderator’s reviewed replacement of the list. **Restore** is a manager reviewing a surviving backup after reinstall. Installation itself never applies that page. A **paused restore** disables only previously running threads. A **restart review** lists those threads and requires separate confirmation before publication. A deliberately saved empty list counts as stored settings. An **unreadable list** needs a non-empty replacement. In an import preview, **resume** continues a paused thread and **start again** starts a new live post for an ended thread.
- The **config page**, `stickymgr/config`, belongs to the older wiki version. An **upgrade** moves an installation to another app version. A repeated delivery during an upgrade leaves the work to the running handler. A **migration** is an upgrade step with a stable ID. One such step checks the final config page revision and retires the page. A settings change saved in the app takes priority over a delayed wiki revision.

## What moderators and developers can observe

**Refresh status** records the last attempt, last success and next expected work for one thread. The **refresh check** is the hourly job at minute 43 UTC. It records a **start** before trying repairs. [Maintenance](src/maintenance/application/hourly.ts) records a **completion** only when every step succeeds. A gap between starts indicates a missed run. A recent start with an older completion can mean the check is still running or a step failed.

**Status** is the read-only mod view. It combines saved settings, refresh status, scheduler state, Reddit posts, backup progress and the latest changes. **Needs attention** marks a failed read, a failed refresh or work the check needs to recover. It can apply to an unfinished handover or ending even after a pause. A **publication recheck** is a queued refresh for the end of a hold. A missing or expired recheck needs recovery by the hourly check. A submitted write with an unknown result needs a moderator to verify it on Reddit.

A **moderator alert** is an actionable message, currently sent by modmail. An **alert latch** suppresses repeats of an ongoing problem until it clears. A **developer log** is diagnostic evidence. A missing line alone cannot tell you whether Reddit performed an action.
