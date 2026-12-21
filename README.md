# Sticky Manager

Sticky Manager runs discussion threads for Reddit moderators. It can publish a fresh post on a schedule or when a discussion fills up, move the pin, and leave a link from the old post to the new one. It can also close a one-off discussion without starting another. Posts and notes come from u/ukpol-megabot.

**Which version do you have?** This guide covers the version with **Sticky Manager threads** in the subreddit mod menu. On the older wiki-based version, keep using `stickymgr/config` until the upgrade. [What changes at upgrade](#moving-from-the-config-page-200).

**Before you start** · A running thread can publish immediately. Post time sets the next rotation. Choose **Paused** if the first post must wait. Import replaces the whole list, so check the preview before confirming.

[Set up a thread](#getting-started) · [Edit or stop it](#managing-threads) · [Restore a backup](#the-backup-page-and-import) · [Check a missed rotation](#status) · [Move a pin](#pin-to-slot) · [Answer a modmail](#moderator-alerts)

## Getting started

Install [Sticky Manager](https://developers.reddit.com/apps/ukpol-megabot) in a subreddit you moderate. If you’re reinstalling, check **Status** first. Review the backup before bringing back any threads.

Open the subreddit’s mod menu on Reddit’s current website or in the Reddit app. Old Reddit shows the first two stickies but has no app menus.

| Where to go                          | Who can use it                | What it does                                               |
| ------------------------------------ | ----------------------------- | ---------------------------------------------------------- |
| **Sticky Manager threads**           | Mods with Everything or Posts | Add, edit, pause, end or import threads                    |
| **Sticky Manager status**            | Any mod                       | Check the live posts, schedules, backup and latest changes |
| **Sticky Manager help**              | Any mod                       | Read short instructions and open this guide                |
| **Pin to slot** in a post’s mod menu | Mods with Everything or Posts | Move, label or unpin that post                             |

### Add a weekly megathread

1. Open **Sticky Manager threads**. Under **Open**, choose **Add a thread** and press **Open**.
2. Give it a permanent **Name**, such as `weekly-chat`. Set **Title** to `Weekly chat — {{date d MMMM yyyy}}` and write the welcome message in **Body**.
3. Choose **Sundays**, enter `16:00` for **Post time (UTC)** and set **Comment cap** to `1000`. This gives you a Sunday rotation and an earlier replacement if the post fills up.
4. Choose **Not pinned** for a trial or pick a free slot. For a link to the next discussion, put `Please continue in {{new post}}.` in **End note**. Choose whether to lock the outgoing post.
5. Set **Start** to **Paused** to review the settings, or **Running now** to publish. Press **Add**.
6. For a paused draft, reopen it and choose **Save and resume** when ready. Open **Sticky Manager status** and check the live post, slot and next refresh.

## How it works

A **managed thread** is the ongoing discussion. Its **thread config** holds the settings. Its **live post** is the Reddit post people are using now.

A **refresh** checks one thread. It might publish its first post, apply an edit, finish an interrupted change or do nothing. A **rotation** replaces the live post. Each thread has its own refresh jobs, so one failed rotation needn’t delay the others.

| Frequency               | What happens next                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| Daily                   | Rotate at the first scheduled time at least six hours after publication.                                  |
| A weekday               | Rotate on that weekday at the chosen UTC time. A post created on that weekday runs to the following week. |
| Only at the comment cap | Wait until the post reaches the cap. There may be no timed job.                                           |
| One-off                 | End at the age limit or comment cap, whichever comes first.                                               |

For recurring threads the comment cap can trigger a rotation before the scheduled time. The six-hour rule applies only to daily scheduled rotations. For example, if a post fills up at 14:00 and the daily time is 16:00, the replacement skips today’s 16:00 rotation. Times stay in UTC throughout the year. In the UK, 16:00 UTC is 16:00 in winter and 17:00 during British Summer Time.

At rotation the app publishes, records and distinguishes the replacement before releasing the outgoing pin and applying the thread’s pin setting. It adds the optional end note to the old post as a distinguished, pinned comment and locks that post if requested. These are separate Reddit actions. If you see only part of the change, [check Status](#status) before intervening.

## Managing threads

In **Sticky Manager threads**, select a thread by name under **Open** and press **Open**. Review its live post and settings. The **Then** choice determines what **Continue** does.

- **Save** and the **Save and…** or **Save, then…** choices commit the settings on this form. Opening a text form this way saves the settings even if you later cancel the text edit.
- **Rotate now…**, **End now…** and **Delete…** open a confirmation. They discard unsaved settings on the first form. Save those separately if you want them to take effect.

If another mod saved first, review the returned form. Fields you left alone pick up their changes. Fields you edited keep your values, including where you both edited the same field. Read the notes beside those fields before saving again. If a post rotated while you were editing it, reopen the thread and check the new post.

### A thread's settings

| Setting                           | How to choose                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Name                              | A unique name, up to 64 characters. Set it when adding the thread. A different name in Import creates a different thread. |
| Title                             | Up to 300 characters. A changed title appears on the **next** post. Reddit can’t rename the one already published.        |
| Frequency and Post time (UTC)     | Choose a daily or weekly time in 24-hour `HH:mm`. Leave the time out for cap-only and one-off threads.                    |
| Comment cap                       | A positive whole number for recurring threads. A one-off can use just an age limit.                                       |
| Age limit (hours)                 | For a one-off only, 1–720 hours from publication. In the form, 0 means no limit of that kind.                             |
| Pin                               | No pin, the previous post’s slot, or a fixed slot from 1 to 6. See [Pin to slot](#pin-to-slot).                           |
| Lock the old post when it rotates | Prevent new comments on the outgoing post. Ending a thread always locks it.                                               |

### A thread's text

**For this post only**, choose **Save, then open this live post's text form**. Edit **Text** and press **Save**. The app keeps this post’s own text through refreshes. The next post uses the thread’s body again. This is useful for a correction or a live update.

**For the thread**, choose **Save, then open the text form (body, end note, final note)**. Edit the fields and press **Save**.

| Field      | Where it appears                                                                                                                            | Limit                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Body       | On the current running post and later posts. If the current post has its own text, choose whether to replace it or keep it until rotation.  | 40,000 characters, also for one-post edits |
| End note   | On the outgoing post at rotation. Each `{{new post}}` becomes a link titled with the replacement’s title.                                   | 10,000 characters                          |
| Final note | On the last post when the thread ends. Leave it blank for no comment. There’s no replacement to link to, so `{{new post}}` is invalid here. | 10,000 characters                          |

#### Date tokens

Use one `{{date …}}` token in a **title**. It uses the publication date and a [date-fns format](https://date-fns.org/docs/format). For 22 April 2026, `{{date yyyy-MM-dd}}` gives `2026-04-22`, `{{date dd/MM/yyyy}}` gives `22/04/2026` and `{{date EEEE d MMMM yyyy}}` gives `Wednesday 22 April 2026`. The form shows today’s example and space remaining. Allow for longer months and weekdays. If the rendered title exceeds 300 characters, the app leaves the current post pinned and asks you to shorten the title. The app leaves dates in body text as typed.

### Running, paused, ended and deleted

| What you want                           | Action                                 | Effect                                                                                                                                       |
| --------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep a discussion going                 | **Running now** or **Save and resume** | A missing post can be published straight away. An overdue post can rotate on resume.                                                         |
| Take a break                            | **Save and pause**                     | Keeps the live post and configured slot. Normal refreshes stop. An ending already underway can still finish.                                 |
| Close the discussion                    | **End now…**                           | Retires the live post and keeps the settings. **Save and start again** starts with a new post.                                               |
| Stop managing a post but leave it alone | **Delete…** and confirm plain deletion | Drops the settings and releases the configured slot. The post keeps its actual pin and lock state. Adding the same name later starts afresh. |

Up to **10** threads can run at once. Paused and ended threads don’t count towards ten. Their saved pin settings still count towards the six configured pins. The slot picker marks their slots as reserved. Choose **Not pinned** on the paused or ended thread and save to free its slot.

### Ending threads, sunsets and one-off threads

An ending leaves no replacement. The app adds the optional final note as a distinguished, pinned comment, unpins the post and locks it. The thread stays listed as ended unless you delete it.

- **End now** opens a confirmation where you can edit the final note. If another action holds the post, a later refresh can finish the ending.
- **Save and sunset** ends a recurring thread the next time its schedule or cap would rotate it. Set the final note first. **Save and cancel the sunset** restores normal rotation.
- **One-off** works well for a single event. Choose **One-off: never replaced**, set an age limit such as 48 hours, a comment cap, or both, and write a final note if you want one.
- **End, then delete** is available on the delete form while a live post remains. The app deletes the settings only after the ending finishes and only if nobody changed or restarted the thread. If it stops, check Status and review the thread before trying again. Plain deletion is unavailable while an ended thread still has a live post to retire.

To **replace** a running recurring post early, choose **Rotate now…** and confirm the post shown. The new post sets the next rotation time. A sunset carries over to that new post.

## The backup page and Import

The app saves changes in its own storage, then updates the mod-only wiki page `stickymgr/backup` in the background. The page holds **every thread config**, including paused and ended threads. Quick saves can share a revision. The revision reason names the latest change and can include the moderator’s username. Check **Status** for backup lag before relying on a revision.

A backup covers settings and templates. It can’t undo a post, restore a comment, recover a one-post edit or reconnect an old live post after a reinstall. Editing the backup page directly won’t update the running app.

### Review or restore a previous version

1. In **Sticky Manager threads**, choose **Import thread configs**.
2. Under **Source**, pick one of the last 25 backup revisions or paste a complete YAML list. For a single mistake, consider editing that thread directly so you keep unrelated changes.
3. Press **Show what would change**. Read the additions, changed fields, pauses, resumes and deletions. Nothing has been saved yet.
4. **Check every deletion.** A missing name removes that thread from management. An old revision also rolls back other mods’ later edits. Keep a copy of the current backup if you might need it.
5. Choose **Replace all thread configs** and press **Continue** only when the whole list is right. If the source or stored list changed, review the new preview. Check **Status** afterwards.

If stored settings are unreadable, use a known-good, non-empty backup. Installation alone never restores or publishes threads. If settings are missing and a Sticky Manager backup exists, open **Sticky Manager threads** and choose a revision or paste corrected YAML.

- **Restore paused** brings settings back without creating posts. Ended threads stay ended. Resume individual threads when ready.
- **Review restarting all previously running threads** lists the new posts and slots. Check for existing discussions before you choose **Confirm restart and publish**. Up to ten threads can run.
- **Start fresh** asks before replacing the current backup with an empty list. Earlier revisions remain in wiki history. If the page is unavailable, retry. Move an unrelated page out of the way before saving.

## Moving from the config page (2.0.0)

On an in-place upgrade from the wiki version, the app checks for a final unapplied revision of `stickymgr/config`. If that revision is invalid, the previous accepted settings remain in use. The app records the move, writes the backup and leaves a notice on the old page if it exists.

After the move, use **Sticky Manager threads**. Check **Status** against your existing posts, read any modmail and reapply edits missed during the changeover. The old page’s history is still useful for comparison. If more than ten threads carried over, they can keep running while you bring the number down.

## Configuration reference

You only need YAML for Import or to read a backup. Use one document per thread, separated by a line containing `---`. Use true or false for switches, quote times and use `|` to keep line breaks. Omit unused options. Unknown keys, duplicate names, anchors and aliases are rejected.

### Reference

| YAML key        | What to enter                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | Required. A unique, non-blank string of up to 64 characters. Names such as `toString` and `__proto__` are reserved.                    |
| `enabled`       | Required. `true` runs the thread. `false` pauses it unless `ended` is true.                                                            |
| `ended`         | Use `true` only with `enabled: false`. Importing an ended state can retire an existing live post.                                      |
| `sunset`        | `true` ends a recurring thread at its next trigger. Only for running or paused recurring threads.                                      |
| `title`         | Required. Non-blank, up to 300 characters before and after filling in the [date token](#date-tokens).                                  |
| `frequency`     | `daily`, `mondays`, `tuesdays`, `wednesdays`, `thursdays`, `fridays`, `saturdays`, `sundays` or `one-off`. Omit for cap-only rotation. |
| `postTime`      | Required with daily or weekly frequency. UTC time such as `"08:05"`. Omit for cap-only and one-off threads.                            |
| `ageLimit`      | One-off only. Whole hours from 1 to 720. A one-off needs this, `maxComments` or both.                                                  |
| `sticky`        | `true` without a slot reuses the previous position, falling back to last. With neither setting, the app leaves the new post unpinned.  |
| `slot`          | A unique number from 1 to 6. Implies pinning. Incompatible with `sticky: false`.                                                       |
| `maxComments`   | Positive whole number. Required for recurring threads. Omit an unused one-off limit in YAML instead of writing 0.                      |
| `lockOnRefresh` | `true` locks the old post when it rotates.                                                                                             |
| `endNote`       | Optional rotation comment. Can include `{{new post}}`.                                                                                 |
| `finalNote`     | Optional ending comment. Each note is limited to 10,000 characters.                                                                    |
| `body`          | Required. Post text, up to 40,000 characters.                                                                                          |

The paste limit is 500,000 characters. The saved list must also fit the backup after formatting, with 1,000 characters reserved for its header. Keep within ten running threads, six pin settings and one thread per numbered slot across the whole list.

### Examples for Import

These four examples start paused. **Pasting them as the whole list would remove any threads you already manage.** Copy the examples you want into a complete backup and check the preview.

```yaml
name: daily-chat
enabled: false
title: "Daily chat — {{date dd/MM/yyyy}}"
frequency: daily
postTime: "08:00"
slot: 1
maxComments: 1500
lockOnRefresh: true
endNote: "Please continue in {{new post}}."
body: |
    What’s happening today?
    Please link to the story you’re discussing.
---
name: weekly-chat
enabled: false
title: "Weekly chat — {{date d MMMM yyyy}}"
frequency: sundays
postTime: "16:00"
sticky: true
maxComments: 1000
body: "What did we miss this week?"
---
name: breaking-news
enabled: false
title: "Breaking news discussion"
maxComments: 2000
endNote: "This thread is full. Continue in {{new post}}."
body: "Post updates with a source."
---
name: match-day
enabled: false
title: "Match day"
frequency: one-off
ageLimit: 12
maxComments: 3000
finalNote: "Thanks for joining us. See you next time."
body: "Use this thread for live discussion."
```

## Status

Open **Sticky Manager status** to see what needs attention first. Select **Open a live post** and press **Open** to check it on Reddit. Leave the selection blank and press **Open** to reload. Checking Status changes nothing.

Status separates the last hourly start from the last successful completion. If a check is overdue by more than 90 minutes since the last success, verify the schedule and live posts.

Status shows running, paused and ended threads, backup progress and the five latest changes. Each entry shows the post ID and actual slot, comments against the cap, who set any own text, the last refresh result and what’s due next. After a failure, compare the last success with the last attempt. An unfinished handover means the replacement may already exist.

When Reddit reports a post deletion, **Latest changes** keeps the action, moderator and time. The title becomes `regular-mt (t3_123)` for a post Sticky Manager can match to a thread it published, or `[deleted post t3_456]` for anyone else’s post or an unknown author. This also applies to a post displaced by a pin.

### A rotation looks late

1. **Check the posts.** Look in New as well as the highlights. Compare the post ID with Status. A new post can exist before it’s pinned. Check the old post for the note, link and lock.
2. **Check the reason and time.** Is the thread running? Check UTC, the daily six-hour rule and the weekly publication day. A cap-only post may simply be waiting for comments.
3. **Check the last refresh.** A failed refresh normally gets a retry about 15 minutes later. An earlier pending refresh can do that work. Avoid pressing Rotate now while a handover or ending is pending.
4. **Check the hourly run.** At minute 43 UTC the app looks for missing or stuck jobs, unapplied changes, missing live posts and unfinished work. It also retries a lagging backup. Status shows the latest recorded run and gaps between runs over eight days. An old last run matters even if no gap is shown yet.
5. **If it’s still stuck**, note the thread name, UTC times and any error. Contact the maintainer before reinstalling or creating a replacement. If a mod takes over manually, pause the thread and check New again to avoid two live discussions.

Deleting a running thread’s post on Reddit can lead to a new one when the app detects the deletion. To stop the thread, pause, end or delete it in **Sticky Manager threads**.

## Pin to slot

Reddit displays up to six community highlights. Slots 1 and 2 also appear as the two stickies on old Reddit. The slot order is shared with posts your team pins outside Sticky Manager.

- **For one post**, open its mod menu and choose **Pin to slot**. Choose a slot and a label (Megathread, Announcement, Event or None), then **Save**. Choose **Not pinned** to unpin it. Positions are consecutive, so you can’t leave empty slots.
- **For every rotation**, set **Pin** on the thread. A fixed slot takes effect on the running post when the change is applied and again on each rotation. A manual move can last until rotation. **Same slot as the last live post** follows the previous position where possible. Automatic pins use the Megathread label.

When all slots are full, **To make room** names the post that would lose its pin. Confirm the displacement or keep that post pinned and cancel the new pin. If the highlights changed, check again. If all six slots belong to other posts, automatic placement waits and sends one alert. Free a slot and let the app retry with the same post. A simultaneous change on Reddit can still displace a highlight.

## Moderator alerts

Check modmail alongside Status. The app suppresses repeat alerts for ongoing failures, so one message can describe a problem that still needs attention.

| What the message says                                       | What to do                                                                                                                       |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Could not refresh a thread or schedule refreshes            | Follow [the checks above](#a-rotation-looks-late). Check whether another thread is still rotating.                               |
| Could not update the backup                                 | The settings were saved. Check backup status again after the next hourly check. Avoid reinstalling from a stale backup.          |
| Cannot read stored settings or could not restore them       | Review and import a known-good backup. With unreadable settings, normal refreshes and cap rotations stop.                        |
| More than ten threads running or settings break a new rule  | Pause extras, fix conflicting slots or correct the named setting. Review the whole list before starting another thread.          |
| Could not finish upgrading or a config page edit was missed | The hourly check retries unfinished upgrade steps. Compare the old wiki revision with the forms and reapply missing edits there. |
| A post lost its pin                                         | Check all six highlights and agree which post should give way before repinning.                                                  |

A rare failure between publishing a replacement and recording its ID can produce a duplicate. Confirm which post the app tracks before removing anything.

## Support and project information

For public bug reports use [GitHub Issues](https://github.com/ivashkin-reddit/ukpol-sticky/issues). Include the action, approximate UTC time, expected result and what happened. Leave out private subreddit links, usernames, wiki contents and unredacted screenshots.

[Privacy policy](PRIVACY.md) · [Terms of use](TERMS.md) · [Contributing](CONTRIBUTING.md) · [BSD 3-Clause licence](LICENSE)
