# Sticky Manager vocabulary

Use these names in code, forms, logs and modmail. The [moderator guide](README.md) explains the controls. [Invariants](INVARIANTS.md) describes the behaviour a change must preserve.

## Follow one discussion

Suppose `weekly-chat` is set to run on Sundays. A moderator changes this week’s wording, moves the post to slot 2 and then sets a sunset. There is still one **managed thread**, one **thread config** and one **live post**. The wording belongs to this post, the move affects the current highlights, and the sunset changes what the app will do next.

| Term               | Meaning                                                                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Managed thread** | A discussion the app manages under one name. It may span many Reddit posts or just one. “Megathread” is a possible title.                                 |
| **Thread config**  | The saved settings and templates for that name. A different name identifies a different thread, even if the title is identical.                           |
| **Live post**      | The Reddit post currently serving the thread. A new thread may be waiting for its first post. A retired post can still be visible on Reddit.              |
| **Body**           | The reusable text for the live post and its successors.                                                                                                   |
| **Own text**       | Text saved for this live post alone. Reddit holds the text. A record tied to the post ID tells refreshes to preserve it and names the moderator and time. |
| **Date token**     | The `{{date …}}` expression in the title, formatted at publication. A change to the title takes effect on a later post.                                   |

## State and triggers

[`lifecycleOf`](src/configuration/domain/threadConfig.ts) derives three states. Deletion removes a thread config. A sunset is a setting on a recurring thread.

| State       | Stored fields                          | What the app does                                                                                       |
| ----------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Running** | `enabled: true`, no true `ended` flag  | Keeps the live post current. A running thread counts towards ten even while waiting for a post.         |
| **Paused**  | `enabled: false`, no true `ended` flag | Keeps settings and any live post. Ordinary refreshes stop. An earlier recorded ending can still finish. |
| **Ended**   | `ended: true` with `enabled: false`    | Finishes retiring the last post and retains the settings. Starting again makes a fresh post.            |

Say **running**, **paused** and **ended** to moderators. Keep `enabled` for the actual field. An ended thread can still have an unfinished ending.

- A **schedule** pairs a daily, weekly or monthly frequency with a UTC post time. It determines replacement times. A running thread can publish its first post immediately.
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

An **end note** accompanies rotation. `{{new post}}` links to the replacement. A **final note** accompanies ending and has no replacement link. Both are optional distinguished, pinned comments. Locking is optional on rotation and mandatory on ending.

## Highlights and pins

**Highlights** are Reddit’s ordered list of up to six pinned posts. A **slot** is a position in that list. Old Reddit shows the first two as stickies. **Pin** and **unpin** describe actions. `sticky` is the saved field name.

A thread’s **pin setting** determines where new posts go. A fixed slot and “same slot as the last live post” are different policies. **Pin to slot** changes a specific post’s position or label. A **displaced post** is the highlight that loses its place when another post enters a full list. Always distinguish the configured slot from the actual slot.

A **publication hold** defers a fourth automatic post in a rolling 15 minutes for one thread. At release, a refresh checks the current post again. A **pending write** records the attempt to submit a post, end note or final note. A known result can be finished. An uncertain result needs **Check Reddit** and an explicit decision by a manager.

## Saved changes and recovery

A **draft** is a paused thread config. A template or duplicate starts as unsaved input with no live post, name or slot. A **preview** is a read-only description of what the settings would do. A **start review** binds the confirmation to the proposed settings, current list, moderator, installation, live post and highlights.

- The **change path** accepts a proposed change, checks the version the moderator saw, plans the result and commits the list with its history entry. A **config problem** explains a rule the proposed settings break.
- A **fingerprint** identifies the contents a form or job saw. A **conflict** means the thread changed while a form was open. A **stale preview** means the import needs another review. A **repeated** submission already had its intended effect.
- The **applied thread config** records what the last refresh used. Comparing it with the stored settings tells the app when it needs to act on a save.
- The **change history** records actions through Sticky Manager, including who acted, when and why. Automatic endings name the app and the trigger. Reddit’s mod log and wiki histories are separate records.
- The **backup page**, `stickymgr/backup`, is a mod-only YAML copy of the whole saved list. A background write can cover several saves. **Import** is a moderator’s reviewed replacement of the list. **Restore** is a manager reviewing a surviving backup after reinstall. Installation itself never applies that page.
- The **config page**, `stickymgr/config`, belongs to the older wiki version. A **migration** is an upgrade step with a stable ID. One such step checks the final config page revision and retires the page.

## What moderators and developers can observe

**Refresh status** records the last attempt, last success and next expected work for one thread. The **refresh check** is the hourly job at minute 43 UTC. It records its run before trying repairs. A recorded start alone cannot establish that every repair succeeded.

**Status** is the read-only mod view. It combines saved settings, refresh status, scheduler state, Reddit posts, backup progress and the latest changes. **Needs attention** marks a failed read, a failed refresh or work the check needs to recover. It can apply to an unfinished ending even after a pause.

A **moderator alert** is an actionable message, currently sent by modmail. An **alert latch** suppresses repeats of an ongoing problem until it clears. A **developer log** is diagnostic evidence. A missing line alone cannot tell you whether Reddit performed an action.
