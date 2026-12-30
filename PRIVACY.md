# Sticky Manager privacy policy

Updated 30 December 2026

Sticky Manager (`ukpol-megabot`) runs on Reddit’s Devvit platform. It has no permission to make external HTTP requests. I don’t sell data or use it for advertising.

## If you comment

The app receives comment events across the subreddit. It uses the post ID and comment count to check whether a thread is full, and the author’s name to skip its own comments. It doesn’t save comment text or commenters’ names from these events. On the menu version, a comment deletion can clear a reference to a note the app was still pinning.

## If you manage threads on the wiki

The [wiki version (1.0.4 and 1.0.5)](https://github.com/ivashkin-reddit/ukpol-sticky/blob/10ec9e89198083b400a894e85338a6d85479747d/README.md) reads `stickymgr/config`. It keeps accepted settings, revision IDs, post and note IDs, comment limits, refresh times and alert status in the subreddit’s app storage. Settings can include names or links you write. If a save is rejected, the modmail can name the moderator who saved it. The app keeps the last accepted settings until they’re replaced. Disabling or removing a thread stops tracking its post. The wiki version doesn’t keep the menu version’s change history.

## If you use Sticky Manager threads

The app checks your Reddit ID and moderator permissions, uses the client type to lay out forms and reads posts, highlights and wiki revisions. It keeps settings, templates, post and note IDs, schedules and recovery records in the subreddit’s app storage. To avoid duplicates, the app records attempts, times and content fingerprints until resolved. If you supply an ID in **Check Reddit**, it reads the post or comment to check the author, subreddit, time, content and, for a note, the parent post. It counts automatic posts per thread over 15 minutes. A deletion marker keeps the post ID and any matching thread name for five minutes so a delayed pin or edit can’t add the title back. If cleanup fails, the hourly check retries the ID for up to 30 days.

- **Other mods** can see recent actions, including usernames, times, settings and post titles. Change history covers up to 50 entries from the past 30 days. New entries and the hourly check trim it. If checks stop, a separate timer clears each inactive list (history or retry IDs) about 30 days after its last addition. Reddit holds the text of one-post edits. The app keeps the post ID and edit time so refreshes preserve the edit. Once an edit is over 30 days old, the app stops showing the editor’s name. The hourly check clears it from storage and retries later if the thread is busy.
- **Deleted posts** lose their copied title in change history when Reddit sends the app a deletion event. The action and post ID stay. For posts the app can match to a thread it published, it also keeps the thread name.
- **Wiki backups** on `stickymgr/backup` include settings and text. The app creates the page with a generic setup line and reason. It sets mod-only access before writing settings or a change summary. New summaries omit the moderator’s username. Older revisions can include usernames or thread names. Removing a thread or uninstalling the app doesn’t erase posts, modmail or wiki history. After reinstalling, a moderator can choose to restore settings.

## Troubleshooting

I can read Devvit logs for both versions. Logs can include moderator usernames, client details, thread names, IDs, timings and error categories. The menu version leaves unexpected exception text out of new failure reports. Older logs can include more detail.

## Questions or deletion requests

Message the developer on the [app page](https://developers.reddit.com/apps/ukpol-megabot) via Reddit with the subreddit and relevant post or action. Keep private details out of public issues. [Reddit’s Privacy Policy](https://www.reddit.com/policies/privacy-policy) covers Reddit’s own records.
