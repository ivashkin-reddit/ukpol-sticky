# Sticky Manager privacy policy

Updated 30 December 2026 · Version with the **Sticky Manager threads** menu

Sticky Manager (`ukpol-megabot`) runs on Reddit’s Devvit platform. It has no permission to make external HTTP requests. I don’t sell data or use it for advertising.

## If you comment

The app receives comment events across the subreddit. It uses the post ID and comment count to check whether a thread is full, and the author’s name to skip its own comments. It doesn’t save comment text or commenters’ names from these events. A comment deletion can clear a reference to a note the app was still pinning.

## If you moderate

The app checks your Reddit ID and moderator permissions, uses the client type to lay out forms and reads posts, highlights and wiki revisions. It keeps settings, templates, post and note IDs, schedules and recovery records in the subreddit’s app storage. To avoid duplicates, the app records attempts, times and content fingerprints until resolved. If you supply an ID in **Check Reddit**, it reads the post or comment to check the author, subreddit, time, content and, for a note, the parent post. It counts automatic posts per thread over 15 minutes. A deletion marker keeps the post ID and any matching thread name for five minutes so a delayed pin or edit can’t add the title back. If cleanup fails, the hourly check retries the ID for up to 30 days.

- **Other mods** can see recent actions, including usernames, times, settings and post titles. Change history covers up to 50 entries from the past 30 days. New entries and the hourly check trim it. If checks stop, a separate timer clears each inactive list (history or retry IDs) about 30 days after its last addition. For a one-post edit, Reddit holds the text. The app records the post ID, editor and time so it can preserve the edit. Once the edit is over 30 days old, the hourly check clears the editor’s name while keeping the edit in place. If the thread is busy, the next check tries again.
- **Deleted posts** lose their copied title in change history when Reddit sends the app a deletion event. The action and post ID stay. For posts the app can match to a thread it published, it also keeps the thread name.
- **Wiki backups** on `stickymgr/backup` include settings and text. The app creates the page with a generic setup line and reason. It sets mod-only access before writing settings or a change summary. New summaries omit the moderator’s username. Older revisions can include usernames or thread names. Removing a thread or uninstalling the app doesn’t erase posts, modmail or wiki history. After reinstalling, a moderator can choose to restore settings.
- **The developer** can read Devvit logs for troubleshooting. Logs can include moderator usernames, client details, thread names, IDs, timings and error categories. The app leaves unexpected exception text out of new failure reports. Earlier records may contain more detail.

## Questions or deletion requests

Message the developer on the [app page](https://developers.reddit.com/apps/ukpol-megabot) via Reddit with the subreddit and relevant post or action. Keep private details out of public issues. [Reddit’s Privacy Policy](https://www.reddit.com/policies/privacy-policy) covers Reddit’s own records.
