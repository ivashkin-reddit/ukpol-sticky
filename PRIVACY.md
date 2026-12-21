# Sticky Manager privacy policy

Updated 21 December 2026 · Version with the **Sticky Manager threads** menu

Sticky Manager (`ukpol-megabot`) runs on Reddit’s Devvit platform. It has no permission to make external HTTP requests. I don’t sell data or use it for advertising.

## If you comment

The app receives comment events across the subreddit. It uses the post ID and comment count to check whether a thread is full, and the author’s name to skip its own comments. It doesn’t save comment text or commenters’ names from these events.

## If you moderate

The app checks your Reddit ID and moderator permissions, uses the client type to lay out forms and reads posts, highlights and wiki revisions. It keeps settings, templates, post and note IDs, schedules and recovery records in the subreddit’s app storage.

- **Other mods** can see recent actions, including usernames, times, settings and post titles. Change history covers up to 50 entries from the past 90 days, trimmed on each new entry.
- **Deleted posts** lose their copied title in change history when Reddit sends the app a deletion event. The action and post ID stay. For posts the app can match to a thread it published, it also keeps the thread name.
- **Wiki backups** on `stickymgr/backup` include settings, text and who made the latest change. The page is mod-only. Removing a thread or uninstalling the app doesn’t erase posts, modmail or wiki history. After reinstalling, a moderator can choose to restore settings.
- **The developer** can read Devvit logs for troubleshooting. These can include usernames, client details, thread names, post IDs and errors.

## Questions or deletion requests

Message the developer on the [app page](https://developers.reddit.com/apps/ukpol-megabot) via Reddit with the subreddit and relevant post or action. Keep private details out of public issues. [Reddit’s Privacy Policy](https://www.reddit.com/policies/privacy-policy) covers Reddit’s own records.
