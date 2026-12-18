# INVARIANTS.md

The guarantees Sticky Manager keeps in every subreddit it is installed on. A change that breaks one is wrong, whatever else it fixes; changing a guarantee itself is the user's decision.

Each guarantee names what breaks without it, the code that keeps it, and the tests that fail when it is broken. A guarantee added without a test says **No test yet**, a gap to close. [tests/invariants.test.ts](tests/invariants.test.ts) fails when a file linked here is gone or a quoted test title is no longer in it, so a commit that moves or renames what a citation names updates the citation too.

## Stored thread configs

### The change path writes every change

Every change to the stored thread configs (a form's save, an import, a restore, the move off the config page, an ending) goes through `changeThreadConfigs`, which commits the list and its change history entry in one transaction and retries a conflict. Nothing else writes the list.

- **Breaks:** a change with no history entry, backup or refresh; one of two saves at once lost.
- **Kept by:** [changePath.ts](src/configuration/changePath.ts), the only caller of `ThreadConfigStore.begin`, which a `no-restricted-syntax` rule in [eslint/architecture.mjs](eslint/architecture.mjs) keeps so. `rotation` reaches it through its `ThreadConfigChanges` port.
- **Checked by:**
    - [redisThreadConfigStore.test.ts](src/configuration/adapters/redisThreadConfigStore.test.ts): "reads the list under a watch, then queues the list and its entry in one transaction"
    - [changePath.test.ts](src/configuration/changePath.test.ts): "starts again after a transaction conflict, and answers busy after three"
    - [architecture.test.ts](tests/architecture.test.ts): "a transaction on the thread configs begun outside the change path"

### An unreadable list never reads as empty

Stored thread configs are validated on every read. A list that fails throws, so refreshes and comment-cap rotations stop until moderators restore it with Import, and they get one moderator alert asking them to (the `UnreadableConfigAlertSent` key, claimed with NX).

- **Breaks:** an empty list means every thread was deleted, so the next refresh would forget every live post.
- **Kept by:** [redisConfigStore.ts](src/configuration/adapters/redisConfigStore.ts); [storedConfigs.ts](src/configuration/storedConfigs.ts) for the alert.
- **Checked by:**
    - [redisThreadConfigStore.test.ts](src/configuration/adapters/redisThreadConfigStore.test.ts): "reads %s as unreadable, saying why"
    - [rotation.test.ts](src/rotation/rotation.test.ts): "fails, touching nothing, when the thread configs cannot be read"
    - [unreadableConfig.integration.test.ts](tests/unreadableConfig.integration.test.ts): "alerts moderators once, and again after a fresh config was stored and then broke"

### Stored data stays readable across releases

A schema change that rejects thread configs an earlier release stored ships with the migration that rewrites them. Import reads every format the backup page has held, upgrading an old document as it reads it.

- **Breaks:** the upgrade leaves every subreddit's list unreadable, which stops every rotation until moderators act.
- **Kept by:** the migrations in [triggers.ts](src/triggers.ts), which the upgrade and the hourly check run; [backupFormat.ts](src/configuration/domain/backupFormat.ts).
- **Checked by:**
    - [migrations.test.ts](src/configuration/migrations.test.ts): "runs each pending migration once, in order, and records it"
    - [earlierReleases.integration.test.ts](tests/earlierReleases.integration.test.ts): "reads the thread configs 1.0.3 stored, for configuration and rotation alike"
    - [earlierReleases.integration.test.ts](tests/earlierReleases.integration.test.ts): "reads a backup page as 2.0.0 writes it, as Import does"
    - A release that changes what it stores adds a frozen fixture of its own there, and keeps the earlier ones.

### A save changes only what it says

Each thread config has one stored form (`withoutUnset`), so a save that changes nothing stores, records and refreshes nothing.

- **Breaks:** history entries and refreshes for changes nobody made.
- **Kept by:** [withoutUnset.ts](src/configuration/domain/withoutUnset.ts), which `planChange` applies to the stored list and to every change.
- **Checked by:**
    - [threadChange.test.ts](src/configuration/domain/threadChange.test.ts): "reads %s as the form saves it, so a save of it changes nothing"
    - [threadChange.test.ts](src/configuration/domain/threadChange.test.ts): "finds nothing to change in a save that changes nothing"

### At most ten threads run

No change starts an eleventh running thread. A list already over ten (a restore, the move off the config page) is stored with one moderator alert, and no thread can be added running or resumed until it is back to ten.

- **Breaks:** the scale the user set on 2026-11-03: ten refreshes due together already take 10 of the scheduler's 60 deliveries a minute.
- **Kept by:** `MAX_RUNNING` in [listProblems.ts](src/configuration/domain/listProblems.ts); [runningCount.ts](src/configuration/runningCount.ts) for the alert.
- **Checked by:**
    - [threadChange.list.test.ts](src/configuration/domain/threadChange.list.test.ts): "refuses an eleventh running thread with the roadmap's wording"
    - [runningCount.test.ts](src/configuration/runningCount.test.ts): "alerts once while more than ten run, and lets go of the latch at ten"

### A form acts on what its moderator saw

A change is checked against the fingerprint of the thread, or of the list, that its form opened with. A change made since answers as a conflict naming who made it, and the form shows again with it merged; a list changed since an import's summary answers as stale.

- **Breaks:** one moderator silently undoing another's change.
- **Kept by:** `checkExpectation` in [changePath.ts](src/configuration/changePath.ts); [threadMerge.ts](src/threadMerge.ts).
- **Checked by:**
    - [changePath.test.ts](src/configuration/changePath.test.ts): "answers a conflict with the stored thread and who changed it"
    - [changePath.test.ts](src/configuration/changePath.test.ts): "answers stale when %s"

## Live posts

### One writer per thread

A thread's live post is published, rotated, ended, given its own text or forgotten only by code holding the thread's lock. Code that finds the lock held leaves the post alone and says so. A moderator's pin of a managed post takes the same lock.

- **Breaks:** two replacements for one thread; a pin interleaved with a rotation.
- **Kept by:** `withThreadLock` in [lockedRefresh.ts](src/rotation/lockedRefresh.ts) (every refresh, Rotate now and End now); [ownText.ts](src/rotation/ownText.ts); [forgetThreadConfigs.ts](src/rotation/forgetThreadConfigs.ts); `holdLivePostLock` in [managedPosts.ts](src/rotation/managedPosts.ts).
- **Checked by:**
    - [rotation.concurrency.test.ts](src/rotation/rotation.concurrency.test.ts): "publish one replacement when two comments reach the comment cap together"
    - [pinToSlot.test.ts](src/highlights/pinToSlot.test.ts): "is busy, pinning and recording nothing, while the managed thread's refresh holds its lock"
    - [ownText.test.ts](src/rotation/ownText.test.ts): "refuses, writing nothing, while a refresh holds the thread's lock"
    - [forgetThreadConfigs.test.ts](src/rotation/forgetThreadConfigs.test.ts): "forgets each thread config's live post holding its lock, and returns the names forgotten"
    - A new writer needs a test of its own.

### Rotations and endings finish after failures

Every step after a rotation publishes its post runs in `finishHandover`, and first checks what Reddit shows or the handover records. Every ending goes through `endLivePost`, which records it in `PendingEndings` before any step, and its final note's comment once added. The next refresh finishes an interrupted rotation or ending without repeating a step; a new rotation or ending step follows the same rule.

A recorded ending is finished before anything else acts on its thread's live post, whatever has happened to the thread since (started again, paused or deleted): every refresh and Rotate now finish it first, End now through `endLivePost`, and forgetting a deleted thread before it forgets. Finishing an ending forgets the thread's live post only while it is the post the ending names. A new action on a live post finishes a recorded ending first.

- **Breaks:** two live posts for one thread; a retired post left pinned; a final note posted twice; a stale ending that stops tracking a later live post, left open with nothing to rotate it.
- **Kept by:** [threadRefresh.ts](src/rotation/threadRefresh.ts); [ending.ts](src/rotation/ending.ts); `rotateNowUnlocked` in [lifecycle.ts](src/rotation/lifecycle.ts); `forgetHeld` in [forgetThreadConfigs.ts](src/rotation/forgetThreadConfigs.ts).
- **Checked by:**
    - [rotateLivePost.faults.test.ts](src/rotation/rotateLivePost.faults.test.ts): "is finished by the retry when $failing fails"
    - [ending.faults.test.ts](src/rotation/ending.faults.test.ts): "distinguishes the recorded final note again, adding no second one, after a failure"
    - [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "finishes an ending a failed lock interrupted, adding the final note once"
    - [threadRefresh.unfinishedEnding.test.ts](src/rotation/threadRefresh.unfinishedEnding.test.ts): "is finished by the refresh of a thread started again, which then publishes a new live post"
    - [lifecycle.rotateNow.test.ts](src/rotation/lifecycle.rotateNow.test.ts): "finishes an ending recorded before the thread was started again, then publishes the replacement"
    - [ending.test.ts](src/rotation/ending.test.ts): "keeps a live post published since the ending was recorded, forgetting only the ended post's records"
    - [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "finishes the ending of a thread started again before Rotate now replaces its post, so the refresh keeps the new one"

### A thread is deleted only once its ending is done

End it first deletes only the ended version of the thread the moderator confirmed. A concurrent edit or restart stops the deletion. An ending left to a refresh, or failed, deletes nothing. The end change itself requests no refresh that could race End now for the lock. If End now finds the lock held, it requests a refresh unless one is already due at once. A plain delete leaves the live post as it is, so neither the delete form nor its handler takes one for an ended thread whose live post is still to end.

- **Breaks:** a live post half ended, with no thread config left to finish it.
- **Kept by:** `endThenDelete` in [lifecycle.ts](src/rotation/lifecycle.ts); `effectsOf` in [threadChange.ts](src/configuration/domain/threadChange.ts); `offersPlainDelete` in [deleteForm.ts](src/deleteForm.ts), which `takesPlainDelete` in [deleteThread.ts](src/deleteThread.ts) checks again.
- **Checked by:**
    - [lifecycle.endNow.test.ts](src/rotation/lifecycle.endNow.test.ts): "deletes nothing when the ending did not finish"
    - [deleteThread.test.ts](src/deleteThread.test.ts): "refuses a plain delete of an ended thread whose live post is still to end, which the form does not offer"
    - [threadChange.end.test.ts](src/configuration/domain/threadChange.end.test.ts): "ends the thread, clears its sunset, saves its final note, and asks for no refresh: its maker ends the live post"
    - [lifecycle.integration.test.ts](tests/lifecycle.integration.test.ts): "ends a thread, then deletes it, once when delivered twice"
    - [lifecycle.integration.test.ts](tests/lifecycle.integration.test.ts): "keeps a thread another moderator started again during End it first"
    - [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "leaves one refresh to finish End now when a pin holds the lock"

### Paused and ended threads stay as they are

A paused thread's live post is never rotated, and is ended only to finish an ending recorded before the thread was paused, which its moderators had already decided. An ended thread stays ended, through restores and upgrades, until a moderator starts it again.

- **Breaks:** a thread moderators stopped, changing under them.
- **Kept by:** `refreshThreadConfig` and `findRunningThreadOf` in [rotation.ts](src/rotation/rotation.ts); `refreshUnlocked` in [threadRefresh.ts](src/rotation/threadRefresh.ts); `findRunningThreadConfig` in [refreshSchedule.ts](src/rotation/refreshSchedule.ts).
- **Checked by:**
    - [rotation.postEvents.test.ts](src/rotation/rotation.postEvents.test.ts): "leaves a paused thread config's live post alone, logging nothing"
    - [rotation.test.ts](src/rotation/rotation.test.ts): "neither refreshes nor forgets a paused thread config: its pending refresh is cancelled and none is recorded"
    - [threadRefresh.unfinishedEnding.test.ts](src/rotation/threadRefresh.unfinishedEnding.test.ts): "is finished by the refresh of a paused thread, which then stops refreshing it"
    - [lifecycle.rotateNow.test.ts](src/rotation/lifecycle.rotateNow.test.ts): "refuses %s"
    - [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "keeps an ended thread ended when an install restores it, publishing nothing"

## Refreshes and recovery

### Every running thread has a refresh to come

Each running thread, and each thread with an ending left to finish (ended, paused or started again), has a pending refresh, or the hourly refresh check requests one. A refresh past its time is replaced.

- **Breaks:** a thread that silently never rotates, or never ends.
- **Kept by:** [refreshCheck.ts](src/rotation/refreshCheck.ts); [refreshSchedule.ts](src/rotation/refreshSchedule.ts).
- **Checked by:**
    - [refreshCheck.test.ts](src/rotation/refreshCheck.test.ts): "requests a refresh of a thread config with a schedule and none pending, and logs it as an error"
    - [refreshCheck.test.ts](src/rotation/refreshCheck.test.ts): "replaces a refresh more than ten minutes past its time"
    - [refreshCheck.lifecycle.test.ts](src/rotation/refreshCheck.lifecycle.test.ts): "requests a refresh of an ended thread that still has a live post, none pending"
    - [refreshCheck.lifecycle.test.ts](src/rotation/refreshCheck.lifecycle.test.ts): "requests a refresh of a thread %s with an unfinished ending"

### A failed refresh is retried

A refresh that fails schedules a retry, unless one is already pending, and records the failure in the thread's refresh status.

- **Breaks:** a thread left broken until its next scheduled time; or, while Reddit is down, a reschedule per failure that churns the scheduler into its limit.
- **Kept by:** `recordFailedRefresh` in [rotation.ts](src/rotation/rotation.ts); `scheduleRetry` in [refreshSchedule.ts](src/rotation/refreshSchedule.ts).
- **Checked by:**
    - [rotation.postEvents.test.ts](src/rotation/rotation.postEvents.test.ts): "schedules a retry fifteen minutes on when the rotation fails"
    - [rotation.postEvents.test.ts](src/rotation/rotation.postEvents.test.ts): "leaves the retry to an earlier refresh already pending, so failures do not reschedule one by one"
    - [rotation.outcome.test.ts](src/rotation/rotation.outcome.test.ts): "records a failed refresh with its failure"
    - [rotation.outcome.test.ts](src/rotation/rotation.outcome.test.ts): "schedules the retry even while Reddit cannot read the live post"
    - [threadRefresh.unfinishedEnding.test.ts](src/rotation/threadRefresh.unfinishedEnding.test.ts): "retries a paused thread's recorded ending after a failure"

### The hourly refresh check leaves a record

The check records each of its runs, the next run warns of any it missed, and the status shows them, so a lost log line is checked against stored state.

- **Breaks:** a dropped log line and a skipped run look the same.
- **Kept by:** [redisRefreshCheckRuns.ts](src/rotation/adapters/redisRefreshCheckRuns.ts); [refreshCheck.ts](src/rotation/refreshCheck.ts).
- **Checked by:**
    - [refreshCheck.runs.test.ts](src/rotation/refreshCheck.runs.test.ts): "warns of the hourly run missed since the run before, naming both times"

## Moderators

### Moderators hear of each problem once

Every failure moderators must act on sends a moderator alert: an unreadable list, a failed refresh, more than ten running, a backup page or a migration that keeps failing. Each alert is latched, so it is sent once until the problem clears. Moderators never see the developer log.

- **Breaks:** a problem nobody sees, or modmail for every failed retry.
- **Kept by:** [redisAlertLatch.ts](src/notifications/adapters/redisAlertLatch.ts); [refreshFailures.ts](src/rotation/refreshFailures.ts).
- **Checked by:**
    - [refreshFailures.test.ts](src/rotation/refreshFailures.test.ts): "sends nothing while an earlier alert about the thread config stands"
    - [rotation.outcome.test.ts](src/rotation/rotation.outcome.test.ts): "re-arms the thread config's failure alert once its refresh succeeds"
    - [backup.test.ts](src/configuration/backup.test.ts): "alerts moderators once when the hourly write fails too, and lets the next failure alert again once one succeeds"
    - [migrations.test.ts](src/configuration/migrations.test.ts): "stops at a failure, alerts once, leaves the rest for the next run, and never throws"

### Every read-only text reads in full, on every client

What a form shows but does not let a moderator change (help's topics, the status, the threads list, the import summary, Pin to slot's highlights) reads in full on desktop and mobile web and in Reddit's iOS and Android apps. Each is declared with `shownText`, as tall as its lines. The UI route edge moves it into the form's description for the apps, which draw a read-only box at one fixed size without scrolling. A list is never cut; only one long config problem or refresh failure is.

- **Breaks:** a moderator on a phone reads part of the status, the thread list or a help topic, and acts on what they could see. After 2.0.0 the forms are the only way to manage threads.
- **Kept by:** [shownText.ts](src/shownText.ts) (`shownText`, `forApps`) and [clientLayout.ts](src/server/clientLayout.ts), called by `serveUiRoute` in [app.ts](src/server/app.ts). A `no-restricted-syntax` rule in [eslint/architecture.mjs](eslint/architecture.mjs) refuses a read-only text field built anywhere else.
- **Checked by:**
    - [shownText.test.ts](src/shownText.test.ts): "is shownText's, or an identity select, on the %s form"
    - [shownText.apps.test.ts](src/shownText.apps.test.ts): "keeps no read-only text field, and every other field, on the %s form"
    - [clientLayout.test.ts](src/server/clientLayout.test.ts): "moves read-only text into the description for %s"
    - [clientLayout.integration.test.ts](tests/clientLayout.integration.test.ts): "gives the help topic in the description to %s"
    - [architecture.test.ts](tests/architecture.test.ts): "a disabled paragraph built outside src/shownText.ts"
    - [statusForm.lists.test.ts](src/statusForm.lists.test.ts): "shows every line of a long list"
    - What a client draws only a playtest shows: the 2026-12-14 playtest read each form on desktop, mobile Chrome, the Android app and the iPhone.

## Security

### Least privilege

`devvit.json` grants Redis and the Reddit API as the app account (`scope: "user"`, no `asUser`) and turns outbound HTTP off. The app holds no settings, tokens or keys. A permission is added only with a feature that uses it.

- **Breaks:** a bug, or a compromised dependency, reaching what the app never needed.
- **Kept by:** [devvit.json](devvit.json).
- **Checked by:**
    - [devvitConfig.test.ts](tests/devvitConfig.test.ts): "grants only the permissions the app uses, with no web view, outbound HTTP or outside endpoint" (it fails on any change to `devvit.json`, so each is deliberate)

### One surface

The routes `devvit.json` declares are the only ones the server answers: no web view (`post`), no `externalEndpoints`, and every other path or method gets 404.

- **Breaks:** an endpoint nobody reviewed.
- **Kept by:** [app.ts](src/server/app.ts); [uiRoutes.ts](src/server/uiRoutes.ts).
- **Checked by:**
    - [app.test.ts](src/server/app.test.ts): "answers %s %s, which devvit.json does not declare, with HTTP 404"
    - [devvitConfig.test.ts](tests/devvitConfig.test.ts): "declares %s, which the server serves"

### Moderators only

A mod UI route identifies the caller as a moderator of the subreddit before it reads anything else, by the moderator listing's entry whose ID is the request's user ID, and a management route (Pin to slot and the threads menu's) as one with the Everything or Posts permission. The status only reads: it writes, schedules and alerts nothing.

- **Breaks:** someone other than the subreddit's moderators changing its pinned threads, or reading their state.
- **Kept by:** `authoriseManager` in [moderators.ts](src/moderators.ts); [threadAccess.ts](src/threadAccess.ts); [status.ts](src/status.ts).
- **Checked by:**
    - [moderators.test.ts](src/moderators.test.ts): "identifies a moderator by the request's user ID, with their name and permissions from the listing"
    - [moderators.test.ts](src/moderators.test.ts): "does not take an entry with the caller's name but another user ID for theirs"
    - [threads.test.ts](src/threads.test.ts): "refuses %s to a caller who is not a moderator, before reading anything"
    - [threads.test.ts](src/threads.test.ts): "refuses %s to a moderator without the Everything or Posts permission, before reading anything"
    - [pinToSlot.test.ts](src/pinToSlot.test.ts): "refuses a caller who is not a moderator before reading anything"
    - [status.test.ts](src/status.test.ts): "refuses a caller who is not a moderator before looking anything up"
    - [threadStatus.test.ts](src/rotation/threadStatus.test.ts): "reads a thread config's live post, comments against its cap, refresh status and handover, and only reads"

### Untrusted input

Request bodies are narrowed from `unknown`, never cast, keeping each field only with the type its form submits. What a form names is checked again before it is used: a post ID is read from Reddit as this subreddit's; a thread is found in the stored list; a live post must be its thread's live post now, before it is read; a revision must be among those the backup page lists; a choice must be one the form offers. A paste's length is checked before it is parsed, and YAML anchors and aliases are refused. No page name comes from a request.

- **Breaks:** a forged submission acting on a post, thread or page its form never showed.
- **Kept by:** [requestBodies.ts](src/server/requestBodies.ts); [threadTokens.ts](src/threadTokens.ts); the handlers beside each form.
- **Checked by:**
    - [requestBodies.threads.test.ts](src/server/requestBodies.threads.test.ts): "read every field of %s mistyped body as absent"
    - [threadTokens.test.ts](src/threadTokens.test.ts): "read %s as no thread"
    - [lifecycle.rotateNow.test.ts](src/rotation/lifecycle.rotateNow.test.ts): "rotates nothing, and reads no post, when the live post is no longer the one the form showed"
    - [importing.test.ts](src/configuration/importing.test.ts): "reads only a revision the backup page lists"
    - [importing.test.ts](src/configuration/importing.test.ts): "refuses a paste over 500,000 characters before parsing it"

### No detail in responses

Errors go to the developer log through `observed`. A trigger or task's response says only `ok` or `error`, and a mod UI route's failure a fixed message.

- **Breaks:** internal state shown to whoever can make a request fail.
- **Kept by:** [observed.ts](src/observed.ts); [app.ts](src/server/app.ts).
- **Checked by:**
    - [app.test.ts](src/server/app.test.ts): "answers a handler's failure with a bare HTTP 500, after logging it"
    - [app.uiRoutes.test.ts](src/server/app.uiRoutes.test.ts): "answers a failure of $path with a fixed message and no detail, after logging it"

### Repeated delivery changes state once

Devvit may deliver an event, task or form submission more than once, so every handler is safe to repeat: a second delivery changes nothing the first did not.

- **Breaks:** duplicate posts, history entries, alerts or deletions.
- **Kept by:** each handler, through the change path's repeat check and the stored state it reads first.
- **Checked by:**
    - [changePath.test.ts](src/configuration/changePath.test.ts): "answers a repeated submission of %s as repeated, writing nothing"
    - [restore.test.ts](src/configuration/restore.test.ts): "does nothing more when delivered twice"
    - [migrations.test.ts](src/configuration/migrations.test.ts): "runs nothing a second time"
    - [retirement.integration.test.ts](tests/retirement.integration.test.ts): "moves the config page's thread configs into the app once, however often it is delivered"
    - The integration tests deliver each route twice: [routes](tests/routes.integration.test.ts), [management](tests/management.integration.test.ts), [threads routes](tests/threadRoutes.integration.test.ts), [lifecycle](tests/lifecycle.integration.test.ts).

### Supply chain

Dependencies install from the lockfile with install scripts blocked. CI fails on any `high` or `critical` audit finding, pins GitHub Actions to commit SHAs (kept current by Dependabot), and checks the server bundle holds no Blocks code.

- **Breaks:** a vulnerable or compromised package shipping in the app.
- **Kept by:** [package-lock.json](package-lock.json); [.github/dependabot.yml](.github/dependabot.yml).
- **Checked by:**
    - [test.yml](.github/workflows/test.yml), on every push
    - [checkServerBundle.mjs](scripts/checkServerBundle.mjs)

## Live state

### Live state keeps its names

The Redis keys, the refresh status's stored reason codes, scheduler job names, refresh jobs' `configName` data and the wiki page `stickymgr/backup` that [AGENTS.md](AGENTS.md)'s Live state section lists keep their spelling. A rename ships with the migration that moves its data.

- **Breaks:** the upgrade orphans that data in every subreddit the app is installed on: live posts forgotten, history lost, the backup unread.
- **Kept by:** the adapters AGENTS.md lists.
- **Checked by:**
    - [liveState.test.ts](tests/liveState.test.ts): "are kept: %s names %s", for every name, from a list that changes only with a migration.
    - Each adapter's tests use its names literally too, as [redisLivePosts.test.ts](src/rotation/adapters/redisLivePosts.test.ts): "saves a handover as JSON in the PendingHandovers hash"
