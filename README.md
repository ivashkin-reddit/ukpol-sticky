# Sticky Manager

Sticky Manager runs discussion threads for Reddit moderators. It can publish a fresh post on a schedule or when a discussion fills up, move the pin, and leave a link from the old post to the new one. It can also close a one-off discussion without starting another. Posts and notes come from u/ukpol-megabot.

**Which version do you have?** If the subreddit mod menu includes **Sticky Manager threads**, follow this guide. Use the menu for settings even if the old wiki page still shows your configuration.

**Still on 1.0.4 or 1.0.5?** Use the [wiki guide](https://github.com/ivashkin-reddit/ukpol-sticky/blob/10ec9e89198083b400a894e85338a6d85479747d/README.md) for `stickymgr/config`. Hold off on wiki edits during the upgrade. [What changes at upgrade](#moving-from-the-config-page).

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

1. Open **Sticky Manager threads**. Under **Open**, choose **Create a draft** on an empty installation or **Add a thread** on an existing one. For a head start, use a [template or copy](#templates-and-copies).
2. Give it a permanent **Name**, such as `weekly-chat`. Set **Title** to `Weekly chat — {{date d MMMM yyyy}}` and write the welcome message in **Body**.
3. Choose **Sundays**, enter `16:00` for **Post time (UTC)** and set **Comment cap** to `1000`. This gives you a Sunday rotation and an earlier replacement if the post fills up.
4. Choose **Not pinned** for a trial or pick a free slot. For a link to the next discussion, put `Please continue in {{new post}}.` in **End note**. Choose whether to lock the outgoing post.
5. Press **Add** to save a paused draft. To publish straight away, choose **Running now** instead and review the example.
6. To start a draft, reopen it and choose **Save and resume**. Check the posting account, title, text, notes, UTC dates and pin effects before **Confirm and start**. The first post can appear within seconds. Check **Sticky Manager status** afterwards.

Check **Mod Tools → Scheduled posts** and any other bots before confirming a start. Sticky Manager can show current highlights but can’t warn you about another tool’s future schedule.

### Templates and copies

Open **Choose a template** or **Template or duplicate**. A template gives you editable text and settings. A copy uses an existing thread’s saved text and schedule. Both open **Paused** and **Not pinned**. Give the draft a new name. Closing it before you press **Add** leaves nothing saved.

| Template          | When the post changes                                                    | Comment cap |
| ----------------- | ------------------------------------------------------------------------ | ----------- |
| Daily discussion  | At the first 08:00 UTC at least six hours after posting, or when full    | 1,500       |
| Weekly discussion | Sundays at 16:00 UTC, or when full                                       | 1,000       |
| Breaking news     | Only when full                                                           | 2,000       |
| One-off event     | Ends after 12 hours or when full, whichever comes first. No replacement. | 3,000       |

All four templates lock the outgoing post by default. Check the text, limits and pin before confirming a start.

## How it works

A **managed thread** is the ongoing discussion. Its **thread config** holds the settings. Its **live post** is the Reddit post people are using now.

A **refresh** checks one thread. It might publish its first post, apply an edit, finish an interrupted change or do nothing. A **rotation** replaces the live post. Each thread has its own refresh jobs, so one failed rotation needn’t delay the others. Saving settings, updating the live post and writing the backup are separate steps. If a change isn’t visible yet, check **Status** before saving again.

| Frequency               | What happens next                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| Daily                   | Rotate at the first scheduled time at least six hours after publication.                                  |
| A weekday               | Rotate on that weekday at the chosen UTC time. A post created on that weekday runs to the following week. |
| Monthly                 | Use a day number, the last day or a named weekday occurrence. Short months use the last available day.    |
| Only at the comment cap | Wait until the post reaches the cap. There may be no timed job.                                           |
| One-off                 | End at the age limit or comment cap, whichever comes first.                                               |

For example, **Monthly** with **Monthly rule** set to `31` at 08:00 UTC rotates on 31 January, 28 February (29 in a leap year) and 31 March. An early rotation on 30 March still leaves 31 March due. A late refresh replaces an overdue post once.

For recurring threads the comment cap can trigger a rotation before the scheduled time. The six-hour rule applies only to daily scheduled rotations. For example, if a post fills up at 14:00 and the daily time is 16:00, the replacement skips today’s 16:00 rotation. Times stay in UTC throughout the year. In the UK, 16:00 UTC is 16:00 in winter and 17:00 during British Summer Time.

At rotation the app publishes, records and distinguishes the replacement before releasing the outgoing pin and applying the thread’s pin setting. It adds the optional end note to the old post as a distinguished, pinned comment and locks that post if requested. These are separate Reddit actions. If you see only part of the change, [check Status](#status) before intervening.

## Managing threads

In **Sticky Manager threads**, select a thread by name under **Open** and press **Open**. Review its live post and settings. The **Then** choice determines what **Continue** does.

- **Preview changes without saving** shows the result if this thread runs, including up to three scheduled dates. A cap, pause or sunset can change what happens.
- **Save** applies settings. Starting, resuming or restarting opens a review first. If the thread, live post or highlights change before you confirm, you may see a fresh review. Check the post ID, title, dates and pin again. Opening a text form this way saves the settings even if you later cancel the text edit.
- **Rotate now…**, **End now…** and **Delete…** open a confirmation. They discard unsaved settings on the first form. Save those separately if you want them to take effect.

If another mod saved first, review the returned form. Fields you left alone pick up their changes. Fields you edited keep your values, including where you both edited the same field. Read the notes beside those fields before saving again. If you chose **Preview changes without saving**, check the merged fields and preview again. A further edit can bring the form back for another review. If a post rotated while you were editing it, reopen the thread and check the new post.

### A thread's settings

| Setting                           | How to choose                                                                                                                                                                             |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                              | A unique name, up to 64 characters. Set it when adding the thread. A different name in Import creates a different thread.                                                                 |
| Title                             | Up to 300 characters. A changed title appears on the **next** post. Reddit can’t rename the one already published.                                                                        |
| Frequency and Post time (UTC)     | Choose a daily, weekly or monthly time in 24-hour `HH:mm`. Leave the time out for cap-only and one-off threads.                                                                           |
| Monthly rule                      | Use `1` through `31`, `last`, or an ordinal and a weekday joined with a hyphen. Examples include `first-monday`, `second-friday`, `third-sunday`, `fourth-thursday` and `last-wednesday`. |
| Comment cap                       | A positive whole number for recurring threads. A one-off can use just an age limit.                                                                                                       |
| Age limit (hours)                 | For a one-off only, 1–720 hours from publication. In the form, 0 means no limit of that kind.                                                                                             |
| Pin                               | No pin, the previous post’s slot, or a fixed slot from 1 to 6. See [Pin to slot](#pin-to-slot).                                                                                           |
| Lock the old post when it rotates | Prevent new comments on the outgoing post. Ending a thread always locks it.                                                                                                               |

### A thread's text

**For this post only**, choose **Save, then open this live post's text form**. Edit **Text** and press **Save**. The app keeps this post’s own text through refreshes. The next post uses the thread’s body again. After 30 days, Threads and Status still show when you edited the post but omit your username.

**For the thread**, choose **Save, then open the text form (body, end note, final note)**. Edit the fields and press **Save**.

| Field      | Where it appears                                                                                                                            | Limit                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Body       | On the current running post and later posts. If the current post has its own text, choose whether to replace it or keep it until rotation.  | 40,000 characters, also for one-post edits |
| End note   | On the outgoing post at rotation. Each `{{new post}}` becomes a link titled with the replacement’s title.                                   | 10,000 characters                          |
| Final note | On the last post when the thread ends. Leave it blank for no comment. There’s no replacement to link to, so `{{new post}}` is invalid here. | 10,000 characters                          |

#### Date tokens

Use one `{{date …}}` token in a **title**. It uses the publication date and a [date-fns format](https://date-fns.org/docs/format). For 22 April 2026, `{{date yyyy-MM-dd}}` gives `2026-04-22`, `{{date dd/MM/yyyy}}` gives `22/04/2026` and `{{date EEEE d MMMM yyyy}}` gives `Wednesday 22 April 2026`. The form shows today’s example and space remaining. Allow for longer months and weekdays. If the rendered title exceeds 300 characters, the app leaves the current post pinned and asks you to shorten the title. The app leaves dates in body text as typed.

### Running, paused, ended and deleted

| What you want                           | Action                                 | Effect                                                                                                            |
| --------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Keep a discussion going                 | **Running now** or **Save and resume** | A missing post can be published straight away. An overdue post can rotate on resume.                              |
| Take a break                            | **Save and pause**                     | Keeps any slot reservation. A handover or ending already under way can still finish.                              |
| Close the discussion                    | **End now…**                           | Closes any live post and keeps the settings. With no live post, this just marks the thread ended.                 |
| Stop managing a post but leave it alone | **Delete…** and confirm plain deletion | Drops the settings and releases any slot reservation. Existing Reddit posts keep their actual pin and lock state. |

To close a live post and remove its settings together, choose **Delete…** and select the option to end it first. Sticky Manager keeps the settings if the ending is incomplete or someone else edits the thread.

**Check the post ID before confirming.** If the thread rotates, gains its first post or loses its live post while **End now** or **Delete** is open, Sticky Manager stops the action. Check **Status**, let any handover finish and reopen the thread to review the current post. Reopen forms left over from an app upgrade too.

**Save and start again** starts an ended thread with a new post. Adding a deleted thread under the same name also starts afresh.

**Pause all running threads** lists affected threads and any recorded work in progress. Posts or Everything moderators can confirm the list. A changed list needs a new review. A pause stops new posts and leaves existing pins alone unless a handover or ending is already under way. Check **Status** for a scheduled retry or a request to verify a post or note. Resume threads individually.

Up to **10** threads can run at once. Paused and ended threads don’t count towards ten. Their saved pin settings still count towards the six configured pins. The slot picker marks their slots as reserved. Choose **Not pinned** on the paused or ended thread and save to free its slot.

### Ending threads, sunsets and one-off threads

An ending leaves no replacement. The app adds the optional final note as a distinguished, pinned comment, unpins the post and locks it. The thread stays listed as ended unless you delete it.

- **End now** opens a confirmation where you can edit the final note. If another action holds the post, a later refresh can finish the ending.
- **Save and sunset** ends a recurring thread the next time its schedule or cap would rotate it. Set the final note first. **Save and cancel the sunset** restores normal rotation.
- **One-off** works well for a single event. Choose **One-off: never replaced**, set an age limit such as 48 hours, a comment cap, or both, and write a final note if you want one.
- **End, then delete** is available on the delete form while a live post remains. The app deletes the settings only after the ending finishes and only if nobody changed or restarted the thread. If it stops, check Status and review the thread before trying again. Plain deletion is unavailable while an ended thread still has a live post to retire.

To **replace** a running recurring post early, choose **Rotate now…** and confirm the post shown. The new post sets the next rotation time. A sunset carries over to that new post.

## The backup page and Import

The app saves changes in its own storage, then updates the mod-only wiki page `stickymgr/backup` in the background. The page holds **every thread config**, including paused and ended threads. Quick saves can share a revision. New revision reasons describe the change without naming the moderator. Older wiki revisions can include usernames. In **Status**, “up to date” means the app last backed up the settings it has now. Status doesn’t check for later edits to the wiki page.

The first revision creates the page. It contains only the setup line. Import rejects it, even if an older version gave it the same label as the first real backup. Pick a revision with the saved settings and check the preview. If setup is the only revision, check **Status** and the mod-only wiki permissions before trying again.

A backup covers settings and templates. It can’t undo a post, restore a comment, recover a one-post edit or reconnect an old live post after a reinstall. Editing the backup page directly won’t update the running app.

### Check a backup without restoring it

In **Sticky Manager threads**, choose **Import thread configs**. Pick the revision under **Source**, press **Show what would change**, then **Cancel** after reading the preview. “It changes nothing” means the settings match by thread name. Check the order separately if it matters. If two revisions have the same label, compare their contents in wiki history.

### Review or restore a previous version

1. In **Sticky Manager threads**, choose **Import thread configs**.
2. Under **Source**, pick one of the last 25 backup revisions or paste a complete YAML list. For a single mistake, consider editing that thread directly so you keep unrelated changes.
3. Press **Show what would change**. Check the additions, changed fields, monthly rules, pauses, resumes, restarts and deletions. Starting an ended thread again creates a new post. Nothing has been saved yet.
4. **Check every deletion.** A missing name removes that thread from management. An old revision also rolls back other mods’ later edits. Keep a copy of the current backup if you might need it.
5. Choose **Replace all thread configs** and press **Continue** only when the whole list is right. If the source or stored list changed, review the new preview. If the settings already match on a repeat submission, the app leaves them alone.
6. Reload **Status**. If several threads are starting, give them time to publish and check the order in **Community highlights**. To move a post, use [Pin to slot](#pin-to-slot). You don’t need to import the list again.

If stored settings are unreadable, choose a known-good backup with at least one thread. Blank or comment-only YAML can’t repair them. Installation alone never restores or publishes threads. If settings are missing and a Sticky Manager backup exists, open **Sticky Manager threads** and choose a revision or paste corrected YAML.

- **Restore paused** brings settings back without creating posts. Ended threads stay ended. Resume individual threads when ready.
- **Review restarting all previously running threads** lists the new posts and slots. Check for existing discussions before you choose **Confirm restart and publish**. Up to ten threads can run.
- **Start fresh** asks before replacing the current backup with an empty list. Earlier revisions remain in wiki history. If the page is unavailable, retry. Move an unrelated page out of the way before saving.

### Stop using Sticky Manager

1. Choose **Pause all running threads** and review the list. Check **Status** for any pending handover, ending or post that needs review. Let it finish or resolve it before another bot takes over.
2. Keep a private copy of the latest `stickymgr/backup` revision if you want the settings. Check that the backup is current first.
3. Decide which posts to unpin or unlock on Reddit. Uninstall the app through Mod Tools. Existing posts, comments, modmail and wiki revisions remain.

## Moving from the config page

On an in-place upgrade from the wiki version, the app checks for a final unapplied revision of `stickymgr/config`. If that revision is invalid, the previous accepted settings remain in use. If you save changes in **Sticky Manager threads** while the upgrade is unfinished, those settings take priority. A retry can’t undo **Pause all**. Check modmail for any skipped wiki revision and reapply only the changes you still want. The app records the move, writes the backup and leaves a notice on the old page if it exists.

If a rotation was partway through, check the replacement’s position in **Status**. For **Same slot as the last live post**, the app keeps a replacement that’s already pinned in place. Otherwise it uses the outgoing post’s position if still visible, or pins last if neither post is pinned. Only the first two slots appear on Old Reddit.

After the move, use **Sticky Manager threads**. Check **Status** against your existing posts, read any modmail and reapply edits missed during the changeover. To compare the last accepted wiki settings with the new list, [use the preview](#check-a-backup-without-restoring-it) with the YAML from that revision of `stickymgr/config`. Cancel after reviewing any differences. If more than ten threads carried over, they can keep running while you bring the number down.

## Configuration reference

You only need YAML for Import or to read a backup. Use one document per thread, separated by a line containing `---`. Use true or false for switches, quote times and use `|` to keep line breaks. Omit unused options. Unknown keys, duplicate names, anchors and aliases are rejected.

Blank documents and comments are ignored. Every other document must contain a thread’s named fields. For example, `enabled: false` pauses a thread, but `false` on its own stops the entire import. Your saved threads stay as they were.

### Reference

| YAML key        | What to enter                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | Required. A unique, non-blank string of up to 64 characters. Names such as `toString` and `__proto__` are reserved.                                                 |
| `enabled`       | Required. `true` runs the thread. `false` pauses it unless `ended` is true.                                                                                         |
| `ended`         | Use `true` only with `enabled: false`. Importing an ended state can retire an existing live post.                                                                   |
| `sunset`        | `true` ends a recurring thread at its next trigger. Only for running or paused recurring threads.                                                                   |
| `title`         | Required. Non-blank, up to 300 characters before and after filling in the [date token](#date-tokens).                                                               |
| `frequency`     | `daily`, `mondays`, `tuesdays`, `wednesdays`, `thursdays`, `fridays`, `saturdays`, `sundays`, `monthly` or `one-off`. Omit for cap-only rotation.                   |
| `monthly`       | Required for `frequency: monthly` only. Quote numeric days in YAML, for example `monthly: "31"`. Other examples include `monthly: last` or `monthly: first-monday`. |
| `postTime`      | Required with daily, weekly or monthly frequency. UTC time such as `"08:05"`. Omit for cap-only and one-off threads.                                                |
| `ageLimit`      | One-off only. Whole hours from 1 to 720. A one-off needs this, `maxComments` or both.                                                                               |
| `sticky`        | `true` without a slot reuses the previous position, falling back to last. With neither setting, the app leaves the new post unpinned.                               |
| `slot`          | A unique number from 1 to 6. Implies pinning. Incompatible with `sticky: false`.                                                                                    |
| `maxComments`   | Positive whole number. Required for recurring threads. Omit an unused one-off limit in YAML instead of writing 0.                                                   |
| `lockOnRefresh` | `true` locks the old post when it rotates.                                                                                                                          |
| `endNote`       | Optional rotation comment. Can include `{{new post}}`.                                                                                                              |
| `finalNote`     | Optional ending comment. Each note is limited to 10,000 characters.                                                                                                 |
| `body`          | Required. Post text, up to 40,000 characters.                                                                                                                       |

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

Status shows when the hourly check last started and when all its steps last succeeded. A recent start with an older completion can mean the check is still running or a step failed. If the last success was more than 90 minutes ago, verify the schedule and live posts.

Status shows running, paused and ended threads, backup progress and the five latest changes from the past 30 days. For monthly threads, check the rule and UTC time alongside the next job. A rule for day 31 still reads 31 in February. Each entry shows the post ID and actual slot, comments against the cap, who set recent own text, the last refresh result and what’s due next. After a failure, compare the last success with the last attempt. An unfinished handover means the replacement may already exist. If Status says the app recorded the post or note, the hourly check can resume the work. If it says **Check Reddit**, verify the result in Threads before allowing a retry.

When Reddit reports a post deletion, **Latest changes** keeps the action, moderator and time. The title becomes `regular-mt (t3_123)` for a post Sticky Manager can match to a thread it published, or `[deleted post t3_456]` for anyone else’s post or an unknown author. This also applies to a post displaced by a pin.

### A rotation looks late

1. **Check the posts.** Look in New as well as the highlights. Compare the post ID with Status. A new post can exist before it’s pinned. Check the old post for the note, link and lock.
2. **Check the reason and time.** Is the thread running? Check UTC, the daily six-hour rule, the weekly publication day or the monthly calendar date. A cap-only post may simply be waiting for comments.
3. **Check the last refresh.** A safe retry normally runs about 15 minutes later. **Check Reddit before retrying** needs a moderator instead. An earlier pending refresh can do that work. Avoid pressing Rotate now while a handover or ending is pending.
4. **Check the hourly run.** At minute 43 UTC the app looks for missing or stuck jobs, unapplied changes, missing live posts and unfinished work. It also retries unfinished upgrades and a lagging backup. Status shows gaps between recorded starts over eight days. An old last run matters even if no gap is shown yet.
5. **If it’s still stuck**, note the thread name, UTC times and any error. Contact the maintainer before reinstalling or creating a replacement. If a mod takes over manually, pause the thread and check New again to avoid two live discussions.

Deleting a running thread’s post on Reddit can lead to a new one when the app detects the deletion. To stop the thread, pause, end or delete it in **Sticky Manager threads**.

## Pin to slot

Reddit displays up to six community highlights. Slots 1 and 2 also appear as the two stickies on old Reddit. The slot order is shared with posts your team pins outside Sticky Manager.

- **For one post**, open its mod menu and choose **Pin to slot**. Choose a slot and a label (Megathread, Announcement, Event or None), then **Save**. Choose **Not pinned** to unpin it. Positions are consecutive, so you can’t leave empty slots.
- **For every rotation**, set **Pin** on the thread. A fixed slot takes effect on the running post when the change is applied and again on each rotation. A manual move can last until rotation. **Same slot as the last live post** follows the previous position where possible. Automatic pins use the Megathread label.

When several threads need the highlights at once, Sticky Manager moves one pin at a time. It queues another check within 15 seconds for each waiting thread. Reddit may take longer to run it. If **Pin to slot** or **Rotate now** says the highlights are changing, reopen the action in a minute and check the current posts before trying again.

**Other pins can shift a post.** A weekly thread set to slot 2 can slide to slot 4 if two other posts move ahead of it. It then drops out of the two stickies on old Reddit. Once the moves finish, use **Pin to slot** to put it back or wait for its next rotation.

When all slots are full, **To make room** names the post that would lose its pin. Confirm the displacement or keep that post pinned and cancel the new pin. The app checks again before pinning. If a different post would lose its place, review the new choice before confirming. If all six slots belong to other posts, the app keeps the new post and sends one alert. Free a slot and check **Status** for the next retry, normally about 15 minutes after the failed attempt. The app reuses the same post. A simultaneous change on Reddit can still displace a highlight.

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

**Automatic posting on hold** means the thread has already published three times in 15 minutes. The fourth automatic post waits until the oldest leaves that window. Check the cap and removals. Saving changes triggers a fresh check. If the hold still applies, the original deadline stands. Status shows when a recheck is queued. A missing or overdue recheck appears under **Needs attention**. The hourly check restores the job or asks for a fresh check when the hold has expired. It doesn’t replay missed posts. A confirmed **Rotate now** bypasses this limit once.

**Check Reddit before retrying** means Reddit might have accepted a post or note without returning a usable ID. Automatic submission stops for this thread.

1. Open **Sticky Manager threads** and select **Check Reddit for** the named thread. Look at the app account’s posts or comments around the UTC time shown. For notes, check the parent post too.
2. If exactly one item matches, choose the verified result and enter the full ID, such as `t3_abc123` for a post or `t1_def456` for a note. Confirm. Sticky Manager checks the account, community, time and content. It refuses a post already in use, including either side of an unfinished handover or a post being ended. If a rotation changes those records during your check, reopen Threads and verify the ID again.
3. Only if you have checked that nothing appeared, leave the ID empty and explicitly allow one retry. If several items could match, cancel and investigate. A matching title alone is insufficient. Don’t delete a suspected duplicate as a test.
4. Reopen Status. Check the replacement, outgoing pin and note. Another uncertain attempt requires a fresh decision.

## Support and project information

**Known limits.** Old Reddit shows only the first two stickies. Other pins can [shift a thread out of those slots](#pin-to-slot). A replacement can also appear in New while the pin or end note is still pending. On the menu version, [check Status](#a-rotation-looks-late) before asking for another post.

**Private reports and deletion requests.** Message the developer listed on the [app page](https://developers.reddit.com/apps/ukpol-megabot) privately on Reddit. I maintain Sticky Manager in my spare time. For a time-sensitive discussion, have a moderator ready to take over.

**Public bugs.** Use [GitHub Issues](https://github.com/ivashkin-reddit/ukpol-sticky/issues). Include the app version if known (or say whether you use the wiki or menus), Reddit client, approximate date and time in UTC, what you tried, what you expected and what happened. Leave out private links, usernames, modmail, wiki contents and full Status reports.

[Privacy policy](https://github.com/ivashkin-reddit/ukpol-sticky/blob/main/PRIVACY.md) · [Terms of use](https://github.com/ivashkin-reddit/ukpol-sticky/blob/main/TERMS.md) · [BSD 3-Clause licence](https://github.com/ivashkin-reddit/ukpol-sticky/blob/main/LICENSE)

For an empty test subreddit, see the [nine-thread rehearsal](https://github.com/ivashkin-reddit/ukpol-sticky/blob/d17ed87cee78cdb4ad2db218d272678adeb19e55/CONTRIBUTING.md#rehearse-nine-thread-configurations). Its YAML replaces all settings and starts seven posts. You can also run it locally without touching Reddit.

For contributors working on this Web version, see the [glossary](https://github.com/ivashkin-reddit/ukpol-sticky/blob/d17ed87cee78cdb4ad2db218d272678adeb19e55/CONTEXT.md), [architecture and request paths](https://github.com/ivashkin-reddit/ukpol-sticky/blob/d17ed87cee78cdb4ad2db218d272678adeb19e55/CONTRIBUTING.md#architecture), [behaviour and regression tests](https://github.com/ivashkin-reddit/ukpol-sticky/blob/d17ed87cee78cdb4ad2db218d272678adeb19e55/INVARIANTS.md) and [local checks](https://github.com/ivashkin-reddit/ukpol-sticky/blob/d17ed87cee78cdb4ad2db218d272678adeb19e55/CONTRIBUTING.md#run-locally).
