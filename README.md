# Sticky Manager

Sticky Manager publishes, pins and rotates recurring discussion threads for [r/ukpolitics](https://www.reddit.com/r/ukpolitics/). It runs on Reddit's [Devvit](https://developers.reddit.com/) platform as the app **ukpol-megabot**, and moderators manage it from the subreddit's mod menu.

- **Scheduled threads:** a new post every day, or on one day each week, at a set UTC time.
- **Comment caps:** a thread that fills up is replaced straight away, whatever its schedule.
- **Clean handovers:** the outgoing post can get a pinned end note pointing readers on, and be locked.
- **Live edits:** a change to a thread's body is applied to its current post in place.
- **Pause and resume:** a paused thread keeps its live post, pinned and open, until it resumes.
- **Endings:** end a thread now, at its next rotation (a sunset), or when a one-off thread reaches its age limit or comment cap; its live post gets a pinned final note, is unpinned and locked, and nothing replaces it.
- **Rotate now:** replace a running thread's live post straight away.
- **Backups:** every change is saved to a mod-only wiki page, which can be imported back, or restored after a reinstall.
- **Moderator alerts:** problems and failures are reported by modmail, once per problem.
- **Slots:** each thread can keep a highlight slot through every rotation, so the weekly megathread stays in old.reddit's first sticky.
- **Pin to slot:** moderators can pin any post into a chosen slot from its mod menu, and see who pinned what in the status.
- **Status:** moderators can see every thread's state, and what needs attention, from the mod menu.

## Getting started

1. Install the app on your subreddit.
2. In the subreddit's mod menu, choose **Sticky Manager threads**, then **Add a thread** (see [Managing threads](#managing-threads)), or **Import thread configs** to bring in several at once (see [The backup page and Import](#the-backup-page-and-import)).
3. For help in the app, choose **Sticky Manager help** in the mod menu: short topics on each part of Sticky Manager, and a link back to this guide. Each field in the forms also says what it does.

If the app was installed before and its backup page is still there, a new install restores the threads from it.

## Common tasks

### Add a weekly megathread

1. In the subreddit's mod menu, choose **Sticky Manager threads**.
2. Under **Open**, choose **Add a thread**, and press **Open**.
3. Fill in:
    - **Name**, fixed once created, such as `weekly-mt`;
    - **Title**, such as `Weekly megathread {{date d MMMM yyyy}}`;
    - **Frequency**, such as **Sundays**, and **Post time (UTC)**, such as `16:00`;
    - **Comment cap**;
    - **Pin**, such as **Slot 1 (old.reddit sticky)**;
    - **Body**.
4. Leave **Start** on **Running now** and press **Add**. The first live post appears in a few seconds.

### Change only this week's live post text

1. In **Sticky Manager threads**, choose the thread under **Open**, and press **Open**.
2. Under **Then**, choose **Save, then open this live post's text form**, and press **Continue**.
3. Edit the text and press **Save**. The next live post takes the thread's body again.

### Change the body for every later post

1. Open the thread as above.
2. Under **Then**, choose **Save, then open the text form (body, end note, final note)**, and press **Continue**.
3. Edit **Body** and press **Save**. The live post shows it within seconds. If the live post has its own text, the form asks whether the new body replaces it.

### Change the title

Open the thread, edit **Title**, leave **Then** on **Save**, and press **Continue**. Reddit can't change titles, so the new title shows from the next rotation.

### Pause a thread over a break, then resume it

1. Open the thread, choose **Save and pause** under **Then**, and press **Continue**. Its live post stays pinned and open, and nothing rotates.
2. To resume, open it again, choose **Save and resume**, and press **Continue**. It rotates at once if its time has passed.

### End a thread now

1. Open the thread, choose **End now… (asks first)** under **Then**, and press **Continue**.
2. Edit **Final note** if you like, choose **End** _name_ **now: lock and unpin its live post**, and press **Continue**. The live post gets the final note, is unpinned and locked, and the thread stays listed as ended.

If another action is using the live post, the next refresh finishes the ending. Check **Sticky Manager status** before trying again.

### Rotate a thread now

1. Open the thread, choose **Rotate now… (asks first)** under **Then**, and press **Continue**.
2. Choose **Rotate** _name_ **now: publish a new live post**, and press **Continue**. The next rotation counts from the new post.

### Let a thread end at its next rotation

1. Give it a final note: open the thread, choose **Save, then open the text form (body, end note, final note)**, fill in **Final note**, and press **Save**.
2. Open it again, choose **Save and sunset**, and press **Continue**. At its next rotation time or comment cap it ends instead of rotating. **Save and cancel the sunset** takes it back.

### Run a one-off thread

Add a thread as above with **Frequency** set to **One-off: never replaced**, an **Age limit (hours)** such as `48`, a **Comment cap** (or 0 for none), and a **Final note**. It ends at its age limit or its comment cap, whichever comes first.

### Start an ended thread again

Open it, choose **Save and start again** under **Then**, and press **Continue**. Its new live post appears in a few seconds.

### Put a different post in old.reddit's first sticky

1. On the post, open its mod menu and choose **Pin to slot**.
2. Choose **Slot** 1 (old.reddit sticky) and a **Label**, and press **Save**. If all six slots are taken, choose under **To make room** which post gives way.

A managed thread pinned to slot 1 takes it back at its next rotation.

### Undo a mistake

1. In **Sticky Manager threads**, choose **Import thread configs** under **Open**, and press **Open**.
2. Under **Source**, choose the backup revision from before the mistake: each is named after the change it followed. Press **Show what would change**.
3. Check the list, choose **Replace all thread configs** under **Next**, and press **Continue**.

### Answer a moderator alert

Each modmail says what happened and what to do; [Moderator alerts](#moderator-alerts) lists them all. Most need nothing: the app retries.

## How it works

Each managed thread is described by a _thread config_. The post currently serving it is its _live post_.

- **Rotation:** a live post is replaced when its scheduled time arrives or it reaches its comment cap, whichever comes first. A thread with no schedule ("Only at the comment cap") is replaced only at its comment cap. A moderator can also rotate a running thread now.
- **Ending:** a thread with a sunset ends at its next rotation time or comment cap instead of rotating, and a one-off thread ends at its age limit or comment cap; a moderator can end any thread now. Its live post gets its final note, pinned, is unpinned and locked, and no new post replaces it. The thread stays listed as ended until a moderator deletes it or starts it again.
- **The six-hour rule:** a daily post created less than six hours before its next scheduled time stays up until the scheduled time after that. This happens when a comment-cap rotation lands shortly before a scheduled one.
- **Handover:** in order:
    1. the old post is unpinned;
    2. the new post is published, distinguished and, if the thread is pinned, pinned with the Megathread label: in its slot, or else in the slot the old post held;
    3. the old post gets its end note, then is locked if the thread locks its old posts.
- **Edits:** a saved body is applied to the live post in place, and a saved pin moves or unpins it at once. Reddit titles cannot be edited, so a new title takes effect at the next rotation.
- **Slots:** Reddit keeps up to six pinned posts, its community highlights; old.reddit shows the first two as its stickies. A thread's live post returns to its slot at each rotation, so moderators can move it in between, by hand or with Pin to slot, without the app moving it back early.
- **Deleted or removed posts:** if a live post is deleted or removed, the app publishes a new one for that thread within the hour. Pausing and resuming the thread gets one straight away.
- **Recovery:** each thread is refreshed on its own, so a thread that fails to rotate does not hold up the others; it is retried within 15 minutes. The retry finishes a rotation the failure interrupted: it pins and distinguishes the new post, and gives the old one its end note and lock, without repeating any step already done. Once an hour, at minute 43, the app also checks that each running thread's next refresh is scheduled and on time, replacing one that is stuck, and refreshes a thread straight away if a saved change has not reached it yet or it has no live post. The same check catches the backup page up if a write to it failed. Each refresh in turn makes sure that hourly check is still scheduled.

The app posts and comments as its own account, u/ukpol-megabot.

## Managing threads

In the subreddit's mod menu, choose **Sticky Manager threads**. Moderators with the Everything or Posts permission can use it; old.reddit shows no app menus.

The threads form says how many threads run, are paused and have ended ("8 of 10 running, 3 paused, 2 ended."), then lists each thread: "regular-mt: running, Sundays 16:00 UTC, slot 1", "budget: running, one-off: ends 48 hours after its post or at 2000 comments, not pinned", "wc-01: paused" or "wc-02: ended", with ", sunset: ends at its next rotation" after a thread with a sunset. Choose a thread to open it, **Add a thread**, **Import thread configs**, or **Help**.

### A thread's settings

The thread form shows the thread's state and its live post, then its settings:

- **Title:** up to 300 characters, with an optional [date token](#date-tokens).
- **Frequency:** Daily, Mondays to Sundays, **Only at the comment cap** for a thread replaced only when it fills, or **One-off: never replaced** for a thread that ends instead (see [Ending threads](#ending-threads-sunsets-and-one-off-threads)).
- **Post time (UTC):** `HH:mm`, 24-hour. Ignored for Only at the comment cap and One-off.
- **Comment cap:** a whole number, 1 or more. A one-off thread ends at it instead, and may leave it at 0, for none, if it has an age limit.
- **Age limit (hours):** one-off threads only: the thread ends this many hours after its live post appears, 1 to 720. Leave it at 0, for none, to end only at the comment cap. Ignored for other frequencies.
- **Pin:** **Not pinned**, **Same slot as the last live post**, or Slot 1 to 6. Slots 1 and 2 are old.reddit's two stickies; a slot another thread holds names it ("Slot 3: wc-01's").
- **Lock the old post when it rotates.**

**Then** says what **Continue** does. These save first: **Save**; **Save, then open the text form (body, end note, final note)**; **Save, then open this live post's text form** (when the thread has a live post); **Save and pause** or **Save and resume**; **Save and sunset** or **Save and cancel the sunset** (recurring threads); and, for an ended thread, **Save and start again**. These ask first, on a form of their own, and save nothing: **Rotate now… (asks first)** (a running recurring thread with a live post), **End now… (asks first)**, and **Delete… (asks first)**. An ended thread offers only Save, the text form, Save and start again, and Delete.

If another moderator changed the thread after you opened the form, the form comes back showing their change, with your own changes kept, and says who changed it and when. Beside each field they changed it notes what it is now; where you both changed the same field, yours is kept, and the note says so. Save again to apply the form as shown. A problem with a value, such as a schedule with no post time, is shown beside the field.

### A thread's text

The text form holds the thread's **Body** (up to 40,000 characters), used for the live post now and every later post; its **End note** (up to 10,000 characters), posted on each live post as it rotates, where `{{new post}}` becomes a link to the new live post; and its **Final note** (up to 10,000 characters), pinned on the live post when the thread ends. Leave the final note empty for none: ending still unpins and locks the post.

If the live post has its own text (below) and the body changes, the form asks whether the new body replaces the live post's own text, or the own text stays until the post rotates.

### One live post's text

**Save, then open this live post's text form** opens the live post text form: the post's text exactly as Reddit holds it, for this post only. Refreshes keep it until the post rotates; the next post takes the thread's body. Reddit can't change titles, and `{{date …}}` is not filled in.

### Deleting a thread

The delete form says what deleting does and asks to confirm. Deleting is final: Sticky Manager forgets the thread. Its live post stays as it is, pinned and open, and its slot is free for Pin to slot. A thread added later under the same name starts with a new post.

While the thread has a live post, the form also offers **End _name_, then delete it**. The live post gets its final note, is unpinned and locked, and only then is the thread deleted. If the ending cannot finish, the thread stays listed as ended. Delete it once its live post is finished. If another moderator edits or restarts the thread during the ending, deletion stops so you can review the change.

### Adding a thread

The add form has a **Name** (up to 64 characters, fixed once created, and not one another thread has), every setting and text above, and **Start**: **Running now**, which publishes its first live post in a few seconds, or **Paused**.

### Running, paused, ended and deleted

- **Running:** the app refreshes and rotates the thread. At most 10 managed threads can run at once: a form that would start an eleventh is refused.
- **Paused:** the thread keeps its slot and stops rotating. Its live post stays as it is unless an earlier ending still needs to finish. Resuming refreshes it at once, which rotates it if its time has passed.
- **Ended:** the app retires the live post without replacing it (see below). The thread stays listed, keeping its settings and texts, and does not count toward the 10 running. **Save and start again** publishes a new live post, counted against the 10.
- **Deleted:** the app forgets the thread and leaves its live post as it is.

### Ending threads, sunsets and one-off threads

Ending a thread retires its live post with no replacement: the post gets the thread's final note as a pinned, distinguished comment (if it has one), is unpinned wherever it sits, and is locked. The thread is then ended. A thread ends:

- **End now:** Then's **End now… (asks first)** opens the End now form with the **Final note** to end with (the thread's own, editable there and saved with the ending) and a choice to end it or keep it. The ending starts straight away. If the live post is busy, the next refresh finishes it.
- **At a sunset:** **Save and sunset** gives a recurring thread a sunset: at its next rotation time or comment cap it ends instead of rotating. Its final note is set in the text form (**Save, then open the text form (body, end note, final note)**); when it has none, the save says so. **Save and cancel the sunset** takes it back; it rotates as before.
- **One-off threads:** a thread with Frequency **One-off: never replaced** has one live post, which ends at the thread's **Age limit (hours)** after it appears, or at its comment cap, whichever comes first. It needs one or both.
- **End it first**, on the delete form (see [Deleting a thread](#deleting-a-thread)).

An ending Sticky Manager makes on its own (a sunset, a one-off's limit) is recorded in the change history as Sticky Manager's change, with its reason. An ending that fails part-way is finished by the next refresh, without repeating a step already done.

**Rotate now** (Then's **Rotate now… (asks first)**, a running recurring thread with a live post) replaces the live post straight away, as a scheduled rotation would; the next rotation counts from the new post. A sunset carries over to the new post.

### Limits

| What                   | Limit                                                        |
| ---------------------- | ------------------------------------------------------------ |
| Name                   | 64 characters                                                |
| Title                  | 300 characters, with the date token and once it is filled in |
| Body, a live post text | 40,000 characters                                            |
| End note, final note   | 10,000 characters each                                       |
| Age limit              | 1 to 720 hours (30 days)                                     |
| Running threads        | 10                                                           |
| Pinned threads         | 6, each in its own slot                                      |
| Every thread together  | 500,000 characters on the backup page                        |

## The backup page and Import

After a change, the app updates the wiki page `stickymgr/backup` in the background with every thread config, as YAML in the format of the [reference](#reference) below. Only moderators can read or edit it. Several quick saves can share a revision. Check **Sticky Manager status** to see whether the page is up to date. Each revision's reason names the latest change, for example "2026-11-15 10:02 UTC, u/mod_user: changed regular-mt (title, body)".

**Import thread configs** replaces every thread config at once:

1. Choose the **Source**: the text pasted below (up to 500,000 characters), or one of the backup page's last 25 revisions, listed by their reasons. An earlier revision undoes the changes since.
2. **Show what would change** lists, by name, the threads it adds, changes (with the fields), deletes, pauses and resumes, and anything that would refuse it.
3. Choose **Replace all thread configs**. If the text was edited, or another moderator changed a thread, after the summary was shown, the app shows the summary as it stands now instead.

Import refuses YAML anchors and aliases (`&` and `*`). When the app's stored thread configs cannot be read, Import is the way back: restore the latest backup.

If the app is uninstalled and installed again, it restores the thread configs from the backup page's latest revision. If that revision cannot be restored, moderators get one modmail, and Import can bring in an earlier one.

## Moving from the config page (2.0.0)

Before version 2.0.0, moderators configured the app on the wiki page `stickymgr/config`. The upgrade to 2.0.0 does this once:

1. If the page's latest revision was saved after the app last read it, the app applies it, as it always did. If it breaks a rule, its author is told by modmail, and the thread configs stay as last applied.
2. The thread configs move into the app, where the threads menu manages them. The change history records the move.
3. The app writes the backup page, mod-only.
4. The config page is replaced with a notice: "Sticky Manager stopped reading this page on _date_ (version 2.0.0). Manage threads from the subreddit's mod menu: Sticky Manager threads, with Sticky Manager help beside it. The thread configs as they stood are on stickymgr/backup and in this page's history."

Edits to `stickymgr/config` after the move do nothing; an edit made around the move is reported to its author by modmail. If more than 10 threads were enabled on the page, all keep running, and moderators get the over-ten alert until enough are paused or deleted.

## Configuration reference

The backup page and Import use YAML. Each thread is a separate document, and documents are separated by a line containing only `---`.

### Rules

- `name`, `enabled`, `title` and `body` are required, and `maxComments` for every thread but a one-off one. Unknown keys are rejected.
- `name` must be unique, 1 to 64 characters long, and not a reserved word such as `toString` or `__proto__`.
- `maxComments` must be a whole number, 1 or more.
- `frequency` and `postTime` must both be set, or both be omitted; a one-off thread (`frequency: one-off`) has no `postTime`.
- A one-off thread needs `ageLimit`, `maxComments` or both. `ageLimit` is a whole number of hours from 1 to 720, and only a one-off thread has one.
- `sunset: true` belongs to a running or paused recurring thread, never a one-off or ended one.
- `ended: true` needs `enabled: false`: an ended thread does not run.
- `finalNote` must not contain `{{new post}}`: an ending has no new post.
- `postTime` uses the 24-hour `HH:mm` format and is always UTC.
- `frequency` is one of `daily`, `mondays`, `tuesdays`, `wednesdays`, `thursdays`, `fridays`, `saturdays`, `sundays` or `one-off`.
- `title` may contain one [date token](#date-tokens).
- Reddit's limits apply: `title` must not be empty and must be at most 300 characters, `body` at most 40,000, and `endNote` and `finalNote` at most 10,000 each.
- `slot` is a whole number from 1 to 6. Paused threads keep their slots, so no two threads can share a slot, and at most six can be pinned (with `slot` or `sticky: true`), since Reddit holds six highlights. `slot` beside `sticky: false` is rejected.
- At most 10 threads can have `enabled: true`.

### Reference

| Option          | Required                      | Type    | Form field                          | Description                                                                                                                                                           |
| --------------- | ----------------------------- | ------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | Yes                           | string  | Name                                | Identifies the thread, and is fixed once it is created: a new name is a different thread.                                                                             |
| `enabled`       | Yes                           | boolean | Start, Save and pause / resume      | Whether the thread runs. When `false`, the thread is paused unless `ended` is also `true`.                                                                            |
| `ended`         | No                            | boolean | End now, Save and start again       | `true` when the thread has ended. The app retires its live post and keeps the thread listed until deleted or started again. Only with `enabled: false`.               |
| `sunset`        | No                            | boolean | Save and sunset / cancel the sunset | When `true`, a recurring thread ends at its next rotation time or comment cap instead of rotating.                                                                    |
| `title`         | Yes                           | string  | Title                               | Title for each new post. May contain one date token. A change takes effect at the next rotation.                                                                      |
| `frequency`     | No                            | string  | Frequency                           | `daily`, or a weekday such as `wednesdays` for one post a week. Omit it together with `postTime` for a thread replaced only at its comment cap.                       |
| `ageLimit`      | No                            | integer | Age limit (hours)                   | One-off threads only: the thread ends this many hours after its live post appears, 1 to 720.                                                                          |
| `postTime`      | No                            | string  | Post time (UTC)                     | Scheduled rotation time, `HH:mm` in UTC. Only valid with `frequency`.                                                                                                 |
| `sticky`        | No                            | boolean | Pin                                 | When `true`, each new post is pinned in the highlight slot its predecessor held; the first goes last. Defaults to `false`.                                            |
| `slot`          | No                            | integer | Pin                                 | 1 to 6: the highlight slot each new post is pinned in, which implies `sticky`. Slots 1 and 2 are old.reddit's two stickies. A change moves the live post at once.     |
| `maxComments`   | Yes, but for a one-off thread | integer | Comment cap                         | The comment cap: when the live post reaches this many comments, it is replaced, or a one-off or sunset thread ends.                                                   |
| `body`          | Yes                           | string  | Body                                | Text of each post. A change is applied to the live post in place.                                                                                                     |
| `endNote`       | No                            | string  | End note                            | A distinguished comment, pinned to the outgoing post once its replacement is published. `{{new post}}` in it becomes a link to the new thread, titled with its title. |
| `lockOnRefresh` | No                            | boolean | Lock the old post                   | When `true`, the outgoing post is locked after its end note is added.                                                                                                 |
| `finalNote`     | No                            | string  | Final note                          | A distinguished comment, pinned to the live post when the thread ends. An ending always unpins and locks the post, final note or not.                                 |

Use YAML block scalars such as `|` for `body`, `endNote` and `finalNote` to keep paragraphs and line breaks.

### Date tokens

A title may contain one `{{date ...}}` token, which is replaced with the date the post is published. The format inside it is a [date-fns format string](https://date-fns.org/docs/format):

| Token                       | Example                   |
| --------------------------- | ------------------------- |
| `{{date yyyy-MM-dd}}`       | `2026-04-22`              |
| `{{date EEEE d MMMM yyyy}}` | `Wednesday 22 April 2026` |
| `{{date dd/MM/yyyy}}`       | `22/04/2026`              |

### Examples for Import

A daily sticky megathread, a weekly thread on a set day, a live event thread replaced only when full, and a one-off thread that ends two days after it appears:

```yaml
name: daily
enabled: true
title: Daily /r/ukpolitics megathread for {{date yyyy-MM-dd}}
frequency: daily
postTime: 02:00
sticky: true
slot: 1
maxComments: 1000
body: |
    This is the daily megathread for /r/ukpolitics.

    Use this post to discuss all aspects of politics in the UK.
endNote: |
    This thread is now closed. Please continue in {{new post}}.
lockOnRefresh: true
---
name: weekend-thread
enabled: true
title: Weekend discussion thread for {{date EEEE d MMMM yyyy}}
frequency: saturdays
postTime: 08:00
sticky: true
maxComments: 1500
body: |
    Welcome to the weekend thread.
---
name: breaking-news
enabled: false
title: Breaking news megathread
sticky: true
maxComments: 2500
body: |
    Use this thread for fast-moving live coverage.
endNote: |
    This live thread is full. Please continue in the newest megathread.
lockOnRefresh: true
---
name: budget
enabled: true
title: Budget day megathread
frequency: one-off
ageLimit: 48
maxComments: 5000
body: |
    Discuss the Budget here.
finalNote: |
    This thread has ended. Thanks for taking part.
```

## Status

To see whether Sticky Manager is working, open the subreddit's mod menu and choose **Sticky Manager status**. Only moderators see the item, and only moderators get an answer. The status changes nothing.

It shows:

- **Summary:** how many managed threads there are, how many need attention, and how many are paused and ended.
- **Hourly refresh check:** when it last ran, and any hourly run it missed in the last eight days; the next run does whatever a missed one would have. It also says if the check is not scheduled; the next refresh starts it again.
- **Thread configs:** how many run, are paused and have ended, anything the thread configs break (such as more than 10 running, after the move), and the backup page: up to date, behind the latest change, or failing (the hourly check retries it). When the stored thread configs cannot be read, it says so, and points to Import.
- **Latest changes:** the five most recent changes: thread changes (endings, with Sticky Manager's reason for one it made on its own, sunsets set and cancelled, and threads started again among them), Rotate now, imports, restores, the move from the config page, own texts, and Pin to slot, with who and when.
- One section per thread, those needing attention first, then running ones, then paused ones, and ended ones last:
    - **Live post:** its title and ID, the slot it is pinned in (and its thread config's slot when that differs), and when it was posted. A paused thread's live post stays as it is unless an earlier ending still needs to finish. An ended thread has none ("None: it has ended.") once its ending is finished.
    - **Comments:** its comment count against its comment cap.
    - **Own text:** who set the live post's own text, and when.
    - **Next refresh:** when the app next looks at the thread, in UTC, and why ("to end it" for a sunset or one-off thread's ending). Paused and ended threads have no next refresh unless an ending needs to finish.
    - **Last refresh:** whether the app's last look at the thread succeeded, and the error if not. **Last success** follows a failure.
    - **Handover:** a rotation that was interrupted part-way; the next refresh finishes it.
    - **Needs attention:** what is wrong, and what the app does next. A paused or ended thread can need attention while an ending is unfinished.

To open a thread's live post, choose it under **Open a live post** and press **Open**. Leave it empty and press **Open** to reload the status.

| Needs attention                                                                    | What to do                                                                                                                 |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Its last refresh failed                                                            | Nothing, usually: the app retries within 15 minutes. If it keeps failing, check the thread on Reddit.                      |
| Its refresh has not run, no refresh is pending, or its saved config is not applied | Nothing: the hourly refresh check repairs it within the hour. If it is still there after an hour, ask the app's developer. |
| It has no live post, or its handover or ending is unfinished                       | Nothing: the hourly refresh check requests a refresh within the hour.                                                      |
| Its live post could not be read from Reddit                                        | Check the post on Reddit. If it was removed, the app publishes a new one within the hour.                                  |
| Could not read its status                                                          | Try again shortly. If it persists, ask the app's developer.                                                                |

## Pin to slot

To pin a post into a chosen slot, open the post's mod menu on new Reddit or in the Reddit apps and choose **Pin to slot**. Moderators with the Everything or Posts permission can use it; old.reddit shows no app menus, but its own sticky button still works.

The form shows the highlights now, then offers:

- **Slot:** 1 to 6, up to one more than the other pinned posts, or **Not pinned** to unpin it. Slots 1 and 2 are old.reddit's two stickies.
- **Label:** Megathread, Announcement, Event or None, shown under the post in new Reddit's highlights.
- **To make room:** shown when all six slots are taken, since pinning another post makes Reddit unpin the sixth. Choose **Unpin "…" to make room** to go ahead, or **Keep "…" pinned** to pin nothing; the form will not save until you choose. If the highlights change in the meantime, it asks again.

A thread's live post can be moved too; it returns to its thread config's slot at its next rotation. Each change is recorded with who made it and when, and the status shows the latest.

## Moderator alerts

The app reports problems to the subreddit's moderators by modmail, once per problem.

| Subject                                                    | Meaning                                                                                                                                     | What to do                                                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Sticky Manager is running more than 10 managed threads     | More than 10 threads run, as after a move from a config page with more.                                                                     | Pause or delete enough in Sticky Manager threads. Until then, no thread can be added running or resumed.          |
| Sticky Manager could not update its backup page            | Writing the backup page has failed since the time given. The thread configs themselves are saved.                                           | Nothing, usually: the app retries every hour. If it persists, ask the app's developer.                            |
| Sticky Manager cannot read its stored thread configs       | The app's saved copy of the thread configs is unreadable, so refreshes and comment-cap rotations stopped.                                   | Open Sticky Manager threads and restore the latest backup with Import.                                            |
| Sticky Manager could not restore its thread configs        | After a reinstall, the backup page's latest revision could not be restored. The modmail says why.                                           | Open Sticky Manager threads and use Import, with an earlier backup revision, say.                                 |
| Sticky Manager could not finish upgrading                  | A step of an upgrade failed. Managed threads keep running meanwhile.                                                                        | Nothing, usually: the app tries again every hour. If no finished upgrade follows within a day, ask the developer. |
| Your last edit to stickymgr/config was not applied         | At the move to 2.0.0, the config page's latest revision broke a rule, so the move kept the thread configs as last applied.                  | Make the change in Sticky Manager threads.                                                                        |
| An edit to stickymgr/config was not applied                | An edit to the config page came after the move, so the app did not read it. It is in the page's history.                                    | Make the change in Sticky Manager threads.                                                                        |
| Sticky Manager's thread configs break rules it now checks  | At the move, or at a restore, the thread configs broke a rule the forms enforce, such as two sharing a slot. They were stored as they were. | Fix them in Sticky Manager threads.                                                                               |
| Sticky Manager unpinned a post to pin thread config _name_ | Pinning the thread's live post needed a seventh highlight, so Reddit unpinned the last one.                                                 | Pin it again with Pin to slot if it should stay, or unpin something else first.                                   |
| Sticky Manager could not refresh thread config _name_      | A refresh of that thread failed, for example because Reddit was unavailable.                                                                | Nothing, usually: the app retries within 15 minutes. If the failure persists, check that thread.                  |
| Sticky Manager could not schedule its refreshes            | The app could not check or schedule its refreshes.                                                                                          | Nothing, usually: the app tries again at the next hourly check. If it persists, ask the app's developer.          |

A rotation interrupted part-way leaves its thread part-way through until the retry finishes it, within 15 minutes if Reddit is back by then. Meanwhile the old post may be unpinned with no replacement yet, or the new post published but not yet pinned, and the old post not yet locked. The failure modmail about a thread is sent once; no further one follows until that thread refreshes successfully.

If a rotation interrupted by the failure published its replacement but could not record it, the retry publishes another. Delete the extra, unpinned post. This is rare: it needs a failure in the moment between Reddit creating the post and the app recording it.

## Privacy and terms

- [Privacy Policy](PRIVACY.md)
- [Terms and Conditions](TERMS.md)

## Development

To build, test or change Sticky Manager, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Sticky Manager is released under the [BSD 3-Clause License](LICENSE).
