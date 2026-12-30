# What a Sticky Manager change must preserve

Use this file when changing how the app saves settings, acts on Reddit or recovers from a failure. Start at the operation you’re changing. Each section states what must survive, links the implementation and gives the tests that exercise it. A change to a guarantee needs the maintainer’s decision.

[Architecture](#architecture) · [Settings](#stored-thread-configs) · [Live posts](#live-posts) · [Recovery](#refreshes-and-recovery) · [Moderators](#moderators) · [Security](#security) · [Stored names](#live-state)

[The citation check](tests/invariants.test.ts) verifies that linked files and quoted test titles exist. Keep those exact titles when moving tests. Add a regression case for a new guarantee or mark the gap **No test yet**. [Contributing](CONTRIBUTING.md) explains the local checks and where live verification is needed.

## Architecture

### Each decision has one owner

Use the [capability map](CONTRIBUTING.md#import-directions) and [workflow rules](CONTRIBUTING.md#workflows-inside-a-capability). Keep the same domain rules for previews, writes and scheduled work. Supply current time, identity and observations to pure rules. Application code calls ports. Composition supplies the implementations. Keep Redis, scheduler and Reddit clients out of decisions and forms.

The server binds a fresh set of operations for each request. Help gets caller lookup and the subreddit name. Status can query but cannot repair. Pin to slot has one command plus its checks. [Each thread form](src/composition/threadForms.ts) receives its own operations. Status, preview and live-post links receive [projected data](src/composition/queries.ts). The Pin form stops if it cannot establish ownership. Only the scheduled reader should claim the unreadable-settings alert. Recheck the caller on each request, including confirmations. Keep rules for imported types and re-exports covered alongside runtime calls.

**Implementation** · [layers.mjs](eslint/layers.mjs) · [architecture.mjs](eslint/architecture.mjs) · [inbound.mjs](eslint/inbound.mjs) · [menus.ts](src/composition/menus.ts) · [jobs.ts](src/composition/jobs.ts) · [ports.ts](src/composition/ports.ts)

<details>
<summary>Evidence and regression tests</summary>

- [architecture.test.ts](tests/architecture.test.ts) exercises permitted and forbidden capability dependencies.
- [inboundArchitecture.test.ts](tests/inboundArchitecture.test.ts) checks the server, wiring, UI and internal workflow boundaries.
- [inboundArchitecture.test.ts](tests/inboundArchitecture.test.ts): "rejects ambient domain input %s"
- [app.test.ts](src/server/app.test.ts): "builds each request's context while serving it, so overlapping requests never share one"
- [menus.test.ts](src/composition/menus.test.ts): "only gives Help a caller lookup and community name"
- [menus.test.ts](src/composition/menus.test.ts): "only gives Status moderator queries"
- [menus.test.ts](src/composition/menus.test.ts): "limits Pin to slot to a single command and its checks"

</details>

## Stored thread configs

### The change path writes every change

Use `changeThreadConfigs` for a form save, Import, restore, migration or automatic ending. Only that path may call `ThreadConfigStore.begin`. Watch the stored list, check the caller’s expectation, plan the change and commit the list and history entry together. On a conflict, read and plan again. After three attempts, return busy. This keeps two simultaneous saves from silently dropping one another.

Rotation reaches the same path through `ThreadConfigChanges`. Request backup, alerts and refresh work after commit. If a follow-up fails, log it and retain the committed result. Otherwise a moderator might resubmit a change that already succeeded.

**Implementation** · [changeThreadConfigs.ts](src/configuration/application/editing/changeThreadConfigs.ts) · [eslint/architecture.mjs](eslint/architecture.mjs)

<details>
<summary>Evidence and regression tests</summary>

- [redisThreadConfigStore.test.ts](src/configuration/adapters/redisThreadConfigStore.test.ts): "reads the list under a watch, then queues the list and its entry in one transaction"
- [changeThreadConfigs.test.ts](src/configuration/application/editing/changeThreadConfigs.test.ts): "starts again after a transaction conflict, and answers busy after three"
- [readBoundaries.test.ts](tests/readBoundaries.test.ts): "a transaction on the thread configs begun outside the change path"
- [changeThreadConfigs.followUps.test.ts](src/configuration/application/editing/changeThreadConfigs.followUps.test.ts): "ask for the backup page's write, which its job makes, so the answer never waits for the wiki"
- [changeThreadConfigs.followUps.test.ts](src/configuration/application/editing/changeThreadConfigs.followUps.test.ts): "leave the change saved when they fail, each failure logged"

</details>

### An unreadable list never reads as empty

Distinguish absent, readable (including an empty list) and unreadable storage. Validate on read. If the list cannot be read, stop ordinary refreshes and cap rotations and alert moderators. Substituting an empty list would tell the app to forget every post. Preserve the backup for a deliberate Import. A fresh successful write rearms the alert.

**Implementation** · [redisConfigStore.ts](src/configuration/adapters/redisConfigStore.ts) · [loadStoredConfigs.ts](src/configuration/application/health/loadStoredConfigs.ts)

<details>
<summary>Evidence and regression tests</summary>

- [redisThreadConfigStore.test.ts](src/configuration/adapters/redisThreadConfigStore.test.ts): "reads %s as unreadable, saying why"
- [rotation.test.ts](src/rotation/application/rotation.test.ts): "fails, touching nothing, when the thread configs cannot be read"
- [unreadableConfig.integration.test.ts](tests/unreadableConfig.integration.test.ts): "alerts moderators once, and again after a fresh config was stored and then broke"

</details>

### Stored data stays readable across releases

A release must read the thread configs and backup documents earlier releases wrote. A stricter reader needs a migration that can still read the old shape. Keep earlier fixtures and add a frozen fixture when the stored format changes.

Fresh installs mark existing migrations as complete before restore. Upgrades run pending steps in order. A failed step stays pending for the hourly check. Record completion only after its work succeeds. The move from `stickymgr/config` must survive a retry without reading its own notice as YAML or losing the last applicable revision.

A delayed wiki revision must never undo a Web save. [The settings store](src/configuration/adapters/redisConfigStore.ts) sets `WebConfigSaved` in the same transaction as the list and its change entry for every save outside the old config page. The flag holds no identity or text. Blocks records lack it. Before applying a different wiki list, [check for that flag](src/configuration/application/editing/changeThreadConfigs.ts) under the list watch on each attempt. Keep the saved list, alert moderators and finish the move if the flag is present.

**Implementation** · [jobs.ts](src/maintenance/application/jobs.ts) · [schema.ts](src/configuration/codecs/schema.ts) · [backupFormat.ts](src/configuration/codecs/backupFormat.ts) · [retirement.ts](src/configuration/application/migration/retirement.ts) · [migrations.ts](src/configuration/application/migration/migrations.ts)

<details>
<summary>Evidence and regression tests</summary>

- [blocksUpgrade.integration.test.ts](tests/blocksUpgrade.integration.test.ts): "retries a blocked wiki move hourly without applying a late edit or replacing the live post"
- [migrations.test.ts](src/configuration/application/migration/migrations.test.ts): "runs each pending migration once, in order, and records it"
- [earlierReleases.integration.test.ts](tests/earlierReleases.integration.test.ts): "reads the thread configs 1.0.3 stored, for configuration and rotation alike"
- [earlierReleases.integration.test.ts](tests/earlierReleases.integration.test.ts): "reads a backup page as 2.0.0 writes it, as Import does"
- [retirement.test.ts](src/configuration/application/migration/retirement.test.ts): "applies a revision nothing applied, marks the page retired once, backs up and writes the notice"
- [retirement.integration.test.ts](tests/retirement.integration.test.ts) covers "keeps Pause all when a delayed final wiki revision would restart the thread".
- [retirement.test.ts](src/configuration/application/migration/retirement.test.ts) covers "rechecks for a Web save after losing the wiki transaction".
- [retirement.test.ts](src/configuration/application/migration/retirement.test.ts): "never reads its own notice as thread configs"
- [restore.test.ts](src/configuration/application/backups/restore.test.ts): "offers review without starting any threads"
- [restore.test.ts](src/configuration/application/backups/restore.test.ts): "leaves stored thread configs alone"
- [blocksUpgrade.integration.test.ts](tests/blocksUpgrade.integration.test.ts): "replaces the global schedule once and preserves the current weekly post and slot"
- [blocksUpgrade.integration.test.ts](tests/blocksUpgrade.integration.test.ts): "rotates once on the first Sunday after migration and keeps the previous sticky slot"

</details>

### A save changes only what it says

Normalise optional values with `withoutUnset` before comparing. An unchanged save writes no list, history entry or refresh request. Preserve fields the form did not display. Text changes in the history record lengths for body and notes. The templates themselves belong in settings and backup.

**Implementation** · [withoutUnset.ts](src/configuration/domain/withoutUnset.ts) · [threadChange.ts](src/configuration/domain/threadChange.ts)

<details>
<summary>Evidence and regression tests</summary>

- [threadChange.test.ts](src/configuration/domain/threadChange.test.ts): "reads %s as the form saves it, so a save of it changes nothing"
- [threadChange.test.ts](src/configuration/domain/threadChange.test.ts): "finds nothing to change in a save that changes nothing"
- [threadChange.test.ts](src/configuration/domain/threadChange.test.ts): "records a text edit as lengths, and refreshes the thread"

</details>

### At most ten threads run

Reject a change that would start an eleventh thread. A migration may reveal more than ten already running. Preserve them, alert once and permit corrections that reduce the problem. Count running threads separately from saved pin settings. Across the list, enforce unique numbered slots, at most six configured pins and the backup size budget. A pause does not free a configured pin.

**Implementation** · [listProblems.ts](src/configuration/domain/listProblems.ts) · [runningCount.ts](src/configuration/application/health/runningCount.ts)

<details>
<summary>Evidence and regression tests</summary>

- [threadChange.list.test.ts](src/configuration/domain/threadChange.list.test.ts): "refuses an eleventh running thread with the roadmap's wording"
- [runningCount.test.ts](src/configuration/application/health/runningCount.test.ts): "alerts once while more than ten run, and lets go of the latch at ten"

</details>

### A form acts on what its moderator saw

Bind edits to the thread the form opened. Compare the expected fingerprint with the watched version. On conflict show the latest values for untouched fields, retain the moderator’s own changes and call out overlapping edits. Require another intentional save. A validation error must keep the original version token. Preview checks the same base as Save. Merge settings and text against the version returned with the conflict. Carry that version and its field fingerprints together, even if a newer read supplies the live post or slot choices. A further edit must trigger another comparison. Import also binds the source text and the **whole** stored list to the preview. A change to either requires review again.

End now, plain Delete and End then delete bind the reviewed settings to the post ID or an explicit absence. Reject old forms that lack this evidence. Rotation checks the mapping and outstanding handover while Configuration watches the list, pending writes and post records. A conflict retries the comparison before committing. After a successful ending, deletion requires the ended settings and no live post. Always take the post to act on from stored state.

**Implementation** · [changeThreadConfigs.ts](src/configuration/application/editing/changeThreadConfigs.ts) · [threadMerge.ts](src/ui/threads/fields/threadMerge.ts) · [importing.ts](src/configuration/application/backups/importing.ts)

<details>
<summary>Evidence and regression tests</summary>

- [formReshow.test.ts](src/ui/threads/forms/formReshow.test.ts) checks settings, texts and refused edits when a new save lands during redisplay.
- [reviewStart.test.ts](src/moderation/application/reviewStart.test.ts) checks that a stale preview returns the conflicting thread even when the new settings match.
- [reviewer.integration.test.ts](tests/reviewer.integration.test.ts) confirms that all three actions leave a successor alone after rotation.
- [lifecycle.confirmations.integration.test.ts](tests/lifecycle.confirmations.integration.test.ts) covers newly published posts, older forms and handovers during a save. The harness injects the Redis conflict only for a watched key.
- [changeThreadConfigs.test.ts](src/configuration/application/editing/changeThreadConfigs.test.ts): "answers a conflict with the stored thread and who changed it"
- [changeThreadConfigs.test.ts](src/configuration/application/editing/changeThreadConfigs.test.ts): "answers stale when %s"
- [importing.test.ts](src/configuration/application/backups/importing.test.ts): "summarises a paste against the stored list, changing nothing"
- [importing.test.ts](src/configuration/application/backups/importing.test.ts): "says when it would replace a stored list that cannot be read"

</details>

### A preview cannot start a thread

Templates open paused and unpinned. A missing, unknown or ambiguous Start choice returns the Add form with Paused selected. Opening a template or reviewing a start leaves the list, history and backup queue unchanged.

Moderation compares the saved and proposed lifecycle before allowing a save. A start requires a matching review. Inspection never writes. Configuration plans the change. Rotation calculates the effect on the current post, pin, title, dates and any publication hold. The form renders these facts without writing settings or posting. On a start, resume or restart, Moderation checks the review against the proposed settings, current list, moderator, subreddit, app account and fresh preview facts. A changed review requires another look. An unchanged review still goes through the watched list transaction.

Pause all uses the reviewed list version. A changed list invalidates that confirmation. A successful pause stops ordinary rotation. Only work already in progress can change posts and pins.

**Implementation** · [reviewStart.ts](src/moderation/application/reviewStart.ts) · [preview.ts](src/rotation/application/status/preview.ts) · [previewText.ts](src/ui/threads/forms/previewText.ts) · [lifecycle.ts](src/moderation/application/lifecycle.ts) · [threadChange.ts](src/configuration/domain/threadChange.ts)

<details>
<summary>Evidence and regression tests</summary>

- [firstUse.integration.test.ts](tests/firstUse.integration.test.ts) checks all four starter schedules, repeated Add submissions, invalid Start choices and an unconfirmed first start.
- [reviewStart.test.ts](src/moderation/application/reviewStart.test.ts) checks enabled Add, resume, restart, duplicate submission and changed preview facts.
- [rotationRehearsal.integration.test.ts](tests/rotationRehearsal.integration.test.ts) exercises the import summary, timed rotations, comment caps and endings.
- [preview.test.ts](src/rotation/application/status/preview.test.ts): "returns facts to the form and keeps the review token stable for an open monthly preview"
- [monthly.integration.test.ts](tests/monthly.integration.test.ts): "identifies the account, slot and rendered title before starting"
- [monthly.integration.test.ts](tests/monthly.integration.test.ts): "shows three dates and leaves previewed changes unsaved"
- [pausedRecovery.integration.test.ts](tests/pausedRecovery.integration.test.ts): "keeps the existing %s retry through Pause all and an hourly check"
- [pausedRecovery.integration.test.ts](tests/pausedRecovery.integration.test.ts): "leaves an unknown result for review after Pause all"
- [refreshSchedule.paused.test.ts](src/rotation/application/scheduling/refreshSchedule.paused.test.ts): "leaves a newer resume's refresh in place when the pause follow-up arrives late"
- [pauseAll.integration.test.ts](tests/pauseAll.integration.test.ts): "requires an up-to-date list, stops once and leaves live posts alone"

</details>

### The backup follows the committed list

A save requests `WriteBackupPage`. The job reads current storage, serialises writes under a lock and checks again for changes during the write. Several saves can share one wiki revision. On first creation write only a fixed heading and generic reason. Confirm mod-only access before submitting settings or their change summary. A setup revision is never a replacement list. Check the content on preview and confirmation, including after reinstall. Older revision labels can be identical. A deliberate empty backup remains distinct. An absent or unreadable list must never overwrite the backup.

The [YAML reader](src/configuration/codecs/threadConfigsText.ts) checks each document before conversion. Skip only blank or comment-only documents. Reject the entire source if any other document lacks named fields, even if it decodes to `false`, `0` or `null`. This applies to pasted text, saved revisions and the final wiki edit during upgrade. A rejected final edit preserves the last accepted settings and alerts moderators.

Invalidate the recorded backup fingerprint before submitting a wiki write. Only a confirmed write can set the new fingerprint. If Reddit writes B but the acknowledgement is lost and the list returns to A, the next check must still write A. A failed write leaves the saved settings intact. Record the failure and let the hourly check catch up. Never apply a backup on installation. Import requires a preview of the entire replacement list. [Configuration](src/configuration/application/restoration/confirmImport.ts) checks the source, step and list again. A surviving backup defaults to a paused restore. Recheck its latest revision before committing. Only a separate restart confirmation can enable previously running threads. A saved empty list cancels recovery. An empty source cannot repair unreadable storage. A repeated Replace all with the same source and already matching list makes no write.

**Implementation** · [backup.ts](src/configuration/application/backups/backup.ts) · [wikiBackupPage.ts](src/configuration/adapters/wikiBackupPage.ts) · [restore.ts](src/configuration/application/backups/restore.ts)

<details>
<summary>Evidence and regression tests</summary>

- [backupSetup.integration.test.ts](tests/backupSetup.integration.test.ts): "keeps a draft name out of the setup revision when making the page mod-only fails"
- [backupSetup.integration.test.ts](tests/backupSetup.integration.test.ts): "refuses a replace confirmation opened on a setup revision before upgrade"
- [threadConfigsText.test.ts](src/configuration/codecs/threadConfigsText.test.ts) checks blank documents, explicit values and optional fields.
- [retirement.integration.test.ts](tests/retirement.integration.test.ts): "keeps the accepted settings and schedule when the last wiki edit is a scalar"
- [importing.test.ts](src/configuration/application/backups/importing.test.ts): "rejects a scalar document in both a pasted list and a backup revision"
- [importing.test.ts](src/configuration/application/backups/importing.test.ts): "distinguishes a pasted setup marker from an intentionally empty backup"
- [backup.test.ts](src/configuration/application/backups/backup.test.ts): "repairs an interrupted wiki write even after settings return to the last recorded list"
- [backup.test.ts](src/configuration/application/backups/backup.test.ts): "writes nothing for an absent list, so a fresh install keeps an old backup page"
- [backup.test.ts](src/configuration/application/backups/backup.test.ts): "writes nothing from an unreadable list, and says so"
- [backup.test.ts](src/configuration/application/backups/backup.test.ts): "writes again when the list changed during its write, then releases the lock"
- [backup.test.ts](src/configuration/application/backups/backup.test.ts): "records a failed write, which the hourly check retries, and releases the lock"
- [wikiBackupPage.test.ts](src/configuration/adapters/wikiBackupPage.test.ts): "creates a missing page with its first line, makes it mod-only and listed, then writes the content"
- [wikiBackupPage.test.ts](src/configuration/adapters/wikiBackupPage.test.ts): "makes an existing page mod-only again before writing to it"

</details>

## Live posts

### One writer per thread

Take the same per-thread lock for refresh, manual rotation, ending, own-text edits, forgetting a thread and changing a managed post’s pin. Recheck which post is live while holding it. If busy, leave the post alone and return the appropriate outcome. A skipped attempt differs from a completed action. Cover contention for every new writer. The two-minute expiry limits abandoned locks.

A managed thread’s lock comes before the installation’s `HighlightLock`. Hold the shared list across slot selection, release and placement. A different thread must never inherit an intermediate order. On contention, queue one fresh automatic check within 15 seconds, retain unfinished work and leave manual decisions to the moderator. The running delivery cannot count as that check, even if its scheduled time is still in the future. A confirmed displacement is checked under the lock. Other tools and Reddit itself can still change the list.

**Implementation** · [highlightSession.ts](src/highlights/application/highlightSession.ts) · [redisHighlightLock.ts](src/highlights/adapters/redisHighlightLock.ts) · [lockedRefresh.ts](src/rotation/application/publication/lockedRefresh.ts) · [ownText.ts](src/rotation/application/management/ownText.ts) · [forgetThreadConfigs.ts](src/rotation/application/publication/forgetThreadConfigs.ts) · [managedPosts.ts](src/rotation/application/management/managedPosts.ts)

<details>
<summary>Evidence and regression tests</summary>

- [rotation.concurrency.test.ts](src/rotation/application/rotation.concurrency.test.ts): "publish one replacement when two comments reach the comment cap together"
- [overlappingPins.integration.test.ts](tests/overlappingPins.integration.test.ts): "keeps both scheduled slots when a second job arrives after the first old pin is released"
- [overlappingPins.integration.test.ts](tests/overlappingPins.integration.test.ts): "replaces an early running job with one distinct retry when highlights are busy"
- [overlappingPins.integration.test.ts](tests/overlappingPins.integration.test.ts): "defers only pin writers and shares one future retry across duplicate deliveries"
- [reconcileWrite.test.ts](src/rotation/application/management/reconcileWrite.test.ts): "keeps the explicit retry available while another thread changes the highlights"
- [pinToSlot.test.ts](src/highlights/application/pinToSlot.test.ts): "is busy, pinning and recording nothing, while the managed thread's refresh holds its lock"
- [ownText.test.ts](src/rotation/application/management/ownText.test.ts): "refuses, writing nothing, while a refresh holds the thread's lock"
- [forgetThreadConfigs.test.ts](src/rotation/application/publication/forgetThreadConfigs.test.ts): "forgets each thread config's live post holding its lock, and returns the names forgotten"

</details>

### An own-text edit belongs to one post

Under the thread lock, verify both the live post ID and the text the moderator opened. Record the own-text marker before asking Reddit to edit. If Reddit refuses, reinstate the previous marker or remove the new one. Add history after acceptance. When a moderator explicitly replaces own text with a new body, drop the marker before requesting the refresh.

An edit exactly 30 days old still shows the editor. After that, omit the name from forms and new refresh logs even if storage cleanup is late. If Reddit refuses a replacement, recheck the deadline before restoring the marker.

The hourly check reads the edit markers by post ID. A handover can leave the outgoing marker behind after the replacement becomes live. Once an edit is older than 30 days, re-read it under the thread lock and clear only the editor’s name. Preserve the marker and edit time. If the thread is busy, try again on the next check. A delivered deletion removes that post’s marker even if the live mapping has moved.

**Implementation** · [ownText.ts](src/rotation/application/management/ownText.ts) · [visibleOwnText.ts](src/rotation/application/visibleOwnText.ts) · [redisLivePosts.ts](src/rotation/adapters/redisLivePosts.ts) · [historyMaintenance.ts](src/rotation/application/cleanup/historyMaintenance.ts)

<details>
<summary>Evidence and regression tests</summary>

- [ownTextRetention.integration.test.ts](tests/ownTextRetention.integration.test.ts): "hides an expired editor in Status and Threads even when the thread lock delays cleanup"
- [ownTextRetention.integration.test.ts](tests/ownTextRetention.integration.test.ts): "a refresh before hourly cleanup protects the edit without logging its expired editor"
- [ownText.test.ts](src/rotation/application/management/ownText.test.ts): "restores edit protection without an expired name after a refused replacement"
- [ownTextRetention.integration.test.ts](tests/ownTextRetention.integration.test.ts): "expires both editor names during a stalled handover without losing edit protection"
- [ownTextRetention.integration.test.ts](tests/ownTextRetention.integration.test.ts): "removes a deleted post's detached edit marker without touching its successor"
- [ownTextRetention.integration.test.ts](tests/ownTextRetention.integration.test.ts): "retries detached attribution on the next idle check after lock contention"
- [historyMaintenance.test.ts](src/rotation/application/cleanup/historyMaintenance.test.ts): "rechecks the editor under the lock before clearing attribution"
- [ownText.test.ts](src/rotation/application/management/ownText.test.ts): "records the own text before editing the post, then records the change and releases the lock"
- [ownText.test.ts](src/rotation/application/management/ownText.test.ts): "keeps the previous own text when Reddit refuses its replacement"
- [ownText.test.ts](src/rotation/application/management/ownText.test.ts): "reports a rotation since the form opened, with the live post now"
- [ownText.test.ts](src/rotation/application/management/ownText.test.ts): "reports text changed since the form opened, with the thread's last change"
- [changeThreadConfigs.followUps.test.ts](src/configuration/application/editing/changeThreadConfigs.followUps.test.ts): "forget the live post's own text before requesting its refresh, when asked"

</details>

### Rotations and endings finish after failures

Render and validate the title before publication. Keep the outgoing pin until the replacement is recorded and distinguished. After publication, record the handover and finish it through `finishHandover`. For each step check the recorded progress or Reddit’s current state before repeating it. Keep the outgoing post, replacement and note IDs distinct. An older handover may lack a slot. For an inherited pin, save the replacement’s position or, if absent, the outgoing position under the highlights lock before either can change. If neither is pinned, use the usual last-slot fallback. Preserve explicit targets. A retry must finish distinguishing, pinning, commenting and locking only where still needed.

For an ending, `endLivePost` records the target before retirement starts and records a final note’s ID once added. Finish a recorded ending before refresh, Rotate now or cleanup can reuse the thread. Clear the live mapping only if it still points to the post being ended. A later restart must survive an old retry.

**Recovering an uncertain write**

Persist the intent before submitting a post or note and the ID immediately afterwards. Reuse a known ID on restart. Without one, stop automatic submission until an authorised moderator verifies an exact result or explicitly permits a retry. A new timeout requires another review. Verify the account, subreddit, creation time, removal state and content. For a note, verify the exact parent post and top-level reply. For a post, reject overlapping attempts with identical content, including the one-second clock tolerance. Check pending writes, live posts, both sides of each handover and unfinished endings under one Redis watch. If a claim changes before the ID is saved, leave the original attempt on hold. If Reddit cannot return the item, keep the write on hold.

An automatic publication spends one allowance per attempt with a confirmed result. Defer a fourth within 15 minutes and re-evaluate when the oldest expires. A settings change can bring the next job forward. If publication remains on hold, restore the original deadline unless the thread already has that recheck. Keep the last actual pin placement until the change is applied. A manual rotation is separate. Recheck the config after claiming the write.

**Implementation** · [threadRefresh.ts](src/rotation/application/publication/threadRefresh.ts) · [redditWrite.ts](src/rotation/application/publication/redditWrite.ts) · [publicationWindow.ts](src/rotation/application/publication/publicationWindow.ts) · [reconcileWrite.ts](src/rotation/application/management/reconcileWrite.ts) · [recoveryRules.ts](src/rotation/domain/recoveryRules.ts) · [ending.ts](src/rotation/application/publication/ending.ts) · [lifecycle.ts](src/rotation/application/management/lifecycle.ts) · [forgetThreadConfigs.ts](src/rotation/application/publication/forgetThreadConfigs.ts)

<details>
<summary>Evidence and regression tests</summary>

- [handovers.integration.test.ts](tests/handovers.integration.test.ts): "preserves a recorded successor when the old post disappears before the mapping changes"
- [reconcileWrite.test.ts](src/rotation/application/management/reconcileWrite.test.ts): "attaches a verified result after losing its acknowledgement, once"
- [postRecovery.integration.test.ts](tests/postRecovery.integration.test.ts): "refuses to take a second thread's saved replacement during its handover"
- [noteRecovery.integration.test.ts](tests/noteRecovery.integration.test.ts): "lets a second moderator verify an uncertain %s only once"
- [redisWriteJournal.test.ts](src/rotation/adapters/redisWriteJournal.test.ts): "refuses a concurrent change to any post claim without writing again"
- [reconcileWrite.test.ts](src/rotation/application/management/reconcileWrite.test.ts): "attaches only the verified top-level end note and finishes without resubmitting it"
- [reconcileWrite.test.ts](src/rotation/application/management/reconcileWrite.test.ts): "requires another decision after a second timeout"
- [publicationWindow.test.ts](src/rotation/application/publication/publicationWindow.test.ts): "holds the fourth automatic post until the first leaves the window and alerts once"
- [automaticHold.integration.test.ts](tests/automaticHold.integration.test.ts): "preserves the original recheck when a save requests an early refresh"
- [automaticHold.integration.test.ts](tests/automaticHold.integration.test.ts): "applies a deferred pin when the cap rises during the hold"
- [recoveryRules.test.ts](src/rotation/domain/recoveryRules.test.ts): "rejects a known result or an overlapping submission for identical content"
- [rotateLivePost.faults.test.ts](src/rotation/application/publication/rotateLivePost.faults.test.ts): "is finished by the retry when $failing fails"
- [ending.faults.test.ts](src/rotation/application/publication/ending.faults.test.ts): "distinguishes the recorded final note again, adding no second one, after a failure"
- [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "finishes an ending a failed lock interrupted, adding the final note once"
- [threadRefresh.unfinishedEnding.test.ts](src/rotation/application/publication/threadRefresh.unfinishedEnding.test.ts): "is finished by the refresh of a thread started again, which then publishes a new live post"
- [lifecycle.rotateNow.test.ts](src/rotation/application/management/lifecycle.rotateNow.test.ts): "finishes an ending recorded before the thread was started again, then publishes the replacement"
- [ending.test.ts](src/rotation/application/publication/ending.test.ts): "keeps a live post published since the ending was recorded, forgetting only the ended post's records"
- [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "finishes the ending of a thread started again before Rotate now replaces its post, so the refresh keeps the new one"
- [threadRefresh.test.ts](src/rotation/application/publication/threadRefresh.test.ts): "records the outgoing position before releasing a pin on a handover with no saved slot"
- [threadRefresh.test.ts](src/rotation/application/publication/threadRefresh.test.ts): "leaves both pins untouched if it cannot record the inherited slot"
- [threadRefresh.test.ts](src/rotation/application/publication/threadRefresh.test.ts): "prefers an explicit destination over the current position of a replacement"
- [blocksUpgrade.integration.test.ts](tests/blocksUpgrade.integration.test.ts): "finishes a Blocks handover with its existing end note even on duplicate delivery"

</details>

### End it first deletes only after a completed ending

Plain deletion removes the config and releases tracking. It leaves the existing Reddit post alone. Both form and handler must refuse that option for an ended thread whose live post still needs retirement.

**End it first** commits the end without racing its own refresh. If End now cannot acquire the lock, request a refresh unless an immediate one exists. A failed or deferred ending leaves the config in place. After a successful ending, delete only the exact ended version that was confirmed. A concurrent edit or restart wins.

**Implementation** · [lifecycle.ts](src/rotation/application/management/lifecycle.ts) · [threadChange.ts](src/configuration/domain/threadChange.ts) · [eligibility check](src/moderation/application/lifecycle.ts) · [deleteForm.ts](src/ui/threads/lifecycle/deleteForm.ts) · [deleteThread.ts](src/ui/threads/lifecycle/deleteThread.ts)

<details>
<summary>Evidence and regression tests</summary>

- [lifecycle.endNow.test.ts](src/rotation/application/management/lifecycle.endNow.test.ts): "deletes nothing when the ending did not finish"
- [deleteThread.test.ts](src/ui/threads/lifecycle/deleteThread.test.ts): "refuses a plain delete of an ended thread whose live post is still to end, which the form does not offer"
- [threadChange.end.test.ts](src/configuration/domain/threadChange.end.test.ts): "ends the thread, clears its sunset, saves its final note, and asks for no refresh: its maker ends the live post"
- [lifecycle.integration.test.ts](tests/lifecycle.integration.test.ts): "ends a thread, then deletes it, once when delivered twice"
- [lifecycle.integration.test.ts](tests/lifecycle.integration.test.ts): "keeps a thread another moderator started again during End it first"
- [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "leaves one refresh to finish End now when a pin holds the lock"

</details>

### Paused and ended threads stay as they are

Ignore ordinary rotation triggers for paused and ended threads and cancel unnecessary jobs. A paused thread can still finish a recorded handover or ending. Keep a job already due within the retry delay. If none is suitable, schedule recovery for the recorded work, including a post ID saved before its handover. Unknown results wait for moderator review. A delayed pause must leave a newer resume alone. An ended thread may still have a post to retire. Restores and repeated events preserve these states until a moderator resumes or restarts the thread.

**Implementation** · [rotation.ts](src/rotation/application/rotation.ts) · [threadRefresh.ts](src/rotation/application/publication/threadRefresh.ts) · [refreshSchedule.ts](src/rotation/application/scheduling/refreshSchedule.ts)

<details>
<summary>Evidence and regression tests</summary>

- [rotation.postEvents.test.ts](src/rotation/application/rotation.postEvents.test.ts): "leaves a paused thread config's live post alone, logging nothing"
- [rotation.test.ts](src/rotation/application/rotation.test.ts): "neither refreshes nor forgets a paused thread config: its pending refresh is cancelled and none is recorded"
- [threadRefresh.unfinishedEnding.test.ts](src/rotation/application/publication/threadRefresh.unfinishedEnding.test.ts): "is finished by the refresh of a paused thread, which then stops refreshing it"
- [lifecycle.rotateNow.test.ts](src/rotation/application/management/lifecycle.rotateNow.test.ts): "refuses %s"
- [lifecycle.endings.integration.test.ts](tests/lifecycle.endings.integration.test.ts): "leaves an ended thread on the wiki at install, publishing nothing"

</details>

### A manual pin affects the intended post

For automatic placement, refuse to add a seventh highlight. Keep the handover pending, alert once and retry the same post after a slot is freed. For a manual pin, recheck managed ownership under the thread lock. Verify which post the final placement snapshot would displace before writing. If that post changed, ask for fresh confirmation. A confirmation for a different post authorises nothing. A manual move changes the highlights. An unchanged fixed slot must not undo that move during routine refresh. Apply the setting on rotation or an actual pin change. Keep subreddit and post lookups local to one request.

**Implementation** · [pinToSlot.ts](src/highlights/application/pinToSlot.ts) · [placement.ts](src/highlights/application/placement.ts) · [managedPosts.ts](src/rotation/application/management/managedPosts.ts) · [redditHighlights.ts](src/highlights/adapters/redditHighlights.ts) · [pinRules.ts](src/rotation/domain/pinRules.ts)

<details>
<summary>Evidence and regression tests</summary>

- [pinToSlot.test.ts](src/highlights/application/pinToSlot.test.ts): "checks displacement after the managed lock is acquired"
- [managedPosts.test.ts](src/rotation/application/management/managedPosts.test.ts): "refuses a stale mapping and releases the lock"
- [pinToSlot.test.ts](src/highlights/application/pinToSlot.test.ts): "changes and records nothing when unpinning a post that is not pinned"
- [pinToSlot.test.ts](src/highlights/application/pinToSlot.test.ts): "asks to confirm, pinning nothing, when all six are taken and the moderator confirmed %s"
- [pinToSlot.test.ts](src/highlights/application/pinToSlot.test.ts): "pins when the moderator confirmed the post Reddit unpins, and records it"
- [redditHighlights.test.ts](src/highlights/adapters/redditHighlights.test.ts): "ask Reddit for the subreddit once, however many lists and reorders follow"
- [redditHighlights.test.ts](src/highlights/adapters/redditHighlights.test.ts): "ask Reddit for a post once, to read it and then pin and unpin it"

</details>

## Refreshes and recovery

### Publication time determines the next trigger

Compute daily, weekly and monthly times in UTC from the live post’s creation time. Allow at least six hours for daily scheduled replacement. On the configured weekday, a weekly post runs to that weekday next week. Clamp missing month days and keep the next calendar occurrence after early or manual rotations. Retain cap lookups until retirement. The comment cap can act earlier. A one-off ends on the first applicable limit. A sunset changes the automatic action to an ending.

**Implementation** · [rotationRules.ts](src/rotation/domain/rotationRules.ts) · [triggers.ts](src/rotation/application/triggers.ts)

<details>
<summary>Evidence and regression tests</summary>

- [rotationRules.test.ts](src/rotation/domain/rotationRules.test.ts): "rotates a $schedule.kind post made at $postedAt at $rotatesAt"
- [rotationRules.test.ts](src/rotation/domain/rotationRules.test.ts): "always rotates at the post time, at least six hours and less than thirty hours after creation"
- [rotationRules.test.ts](src/rotation/domain/rotationRules.test.ts): "is the comment cap once reached, whatever the schedule"
- [rotationRules.test.ts](src/rotation/domain/rotationRules.test.ts): "never comes due by time without a schedule"
- [oneOff.integration.test.ts](tests/oneOff.integration.test.ts)

</details>

### Each thread has the work its state requires

A running thread must have a way to reach its next trigger. A scheduled rotation or age limit needs timed work. A current cap-only thread can wait for a comment without a timed job. Missing posts, unapplied settings and unfinished handovers need prompt attention. After a pause, keep recovery for recorded work separate from ordinary rotation. Use the actual pending jobs for recovery in Status and in the hourly check.

The hourly check and Status share [the recovery decision](src/rotation/application/readPublicationWindow.ts). A hold is healthy only when a job for that thread is queued at the actual deadline. A missing or expired recheck needs repair. Recorded results and handovers can need completion even after pausing. An uncertain submission requires a moderator to verify what Reddit accepted. Status reports these facts without scheduling work. Replace stuck jobs at least ten minutes overdue. Leave a near-term retry in place when it already covers the work. For a named thread, capture its existing job IDs before registering a replacement. Cancel only captured IDs and only after acceptance. A listing taken after registration could include another request’s replacement. Independent writers can leave more than one delivery. Each delivery must recheck the current thread before publishing.

**Implementation** · [refreshCheck.ts](src/rotation/application/scheduling/refreshCheck.ts) · [refreshSchedule.ts](src/rotation/application/scheduling/refreshSchedule.ts) · [refreshRules.ts](src/rotation/domain/refreshRules.ts) · [schedulerRefreshJobs.ts](src/rotation/adapters/schedulerRefreshJobs.ts)

<details>
<summary>Evidence and regression tests</summary>

- [refreshCheck.test.ts](src/rotation/application/scheduling/refreshCheck.test.ts): "requests a refresh of a thread config with a schedule and none pending, and logs it as an error"
- [refreshCheck.test.ts](src/rotation/application/scheduling/refreshCheck.test.ts): "replaces a refresh more than ten minutes past its time"
- [refreshCheck.lifecycle.test.ts](src/rotation/application/scheduling/refreshCheck.lifecycle.test.ts): "requests a refresh of an ended thread that still has a live post, none pending"
- [refreshCheck.lifecycle.test.ts](src/rotation/application/scheduling/refreshCheck.lifecycle.test.ts): "requests a refresh of a thread %s with an unfinished ending"
- [refreshRules.test.ts](src/rotation/domain/refreshRules.test.ts): "needs no refresh for a thread config with a live post and no schedule"
- [refreshRules.test.ts](src/rotation/domain/refreshRules.test.ts): "leaves a need now to a refresh of it due within the retry delay"
- [schedulerRefreshJobs.test.ts](src/rotation/adapters/schedulerRefreshJobs.test.ts) checks that a concurrent delivery survives cleanup.
- [refreshSchedule.everyThread.test.ts](src/rotation/application/scheduling/refreshSchedule.everyThread.test.ts) checks that a rejection leaves other registrations time to finish.
- [schedulerRefreshJobs.test.ts](src/rotation/adapters/schedulerRefreshJobs.test.ts): "replaces one thread config's refreshes by scheduling the new one first, leaving others' alone"

</details>

### A failed refresh is retried

Record the failed attempt and keep the last success visible. For safe failures request a retry about 15 minutes later, preserving an earlier suitable job. A newer saved version takes priority. Repeated failures must not keep pushing a retry back or create a rapid loop around an overdue rotation. Failure to reread Reddit must not prevent requesting a retry.

**Implementation** · [rotation.ts](src/rotation/application/rotation.ts) · [refreshSchedule.ts](src/rotation/application/scheduling/refreshSchedule.ts)

<details>
<summary>Evidence and regression tests</summary>

- [rotation.postEvents.test.ts](src/rotation/application/rotation.postEvents.test.ts): "schedules a retry fifteen minutes on when the rotation fails"
- [rotation.postEvents.test.ts](src/rotation/application/rotation.postEvents.test.ts): "leaves the retry to an earlier refresh already pending, so failures do not reschedule one by one"
- [rotation.outcome.test.ts](src/rotation/application/rotation.outcome.test.ts): "records a failed refresh with its failure"
- [rotation.outcome.test.ts](src/rotation/application/rotation.outcome.test.ts): "schedules the retry even while Reddit cannot read the live post"
- [threadRefresh.unfinishedEnding.test.ts](src/rotation/application/publication/threadRefresh.unfinishedEnding.test.ts): "retries a paused thread's recorded ending after a failure"
- [refreshRules.test.ts](src/rotation/domain/refreshRules.test.ts): "schedules the refresh five seconds after the rotation time"
- [refreshRules.test.ts](src/rotation/domain/refreshRules.test.ts): "applies a stored version at once even after a failure, so the retry cannot replace the save's refresh"
- [candidate.integration.test.ts](tests/candidate.integration.test.ts): "recovers one rejected replacement during ten rotations, duplicate cap events and hourly backup catch-up"

</details>

### The hourly refresh check leaves a record

Record each hourly run before repairs. Keep an eight-day window and derive gaps **between** runs. An old most-recent timestamp can signal a stall before a later run exposes a gap. Maintenance attempts each step in order even after a failure. After recording the start, prune history and retry deletion cleanup, run migrations, check thread refreshes, catch up the backup and check the running count. A recorded start proves entry. Only advance `RefreshCheckLastCompleted` after all steps succeed. Preserve the previous completion on failure.

[Maintenance](src/maintenance/application/jobs.ts) claims [AppUpgradeLock](src/maintenance/adapters/redisUpgradeLock.ts) before replacing the hourly registration. A duplicate delivery leaves migration and scheduling to the holder. Await every started registration and cancellation even if one fails. Retain the old unnamed job until all named schedules succeed. Release the claim on success or failure. It expires after two minutes if the handler stops. A later delivery can run the upgrade again. [Overlapping upgrade tests](tests/overlappingUpgrade.integration.test.ts) exercise both the duplicate and retry paths.

**Delivery boundary.** Snapshot prior hourly IDs, register the replacement and only then cancel superseded IDs. Rejection leaves the old registration intact. A subsequent refresh can restart it, provided a refresh runs. Verify the next real minute-43 run after an upgrade. A successful scheduling call alone is insufficient.

**Implementation** · [redisRefreshCheckRuns.ts](src/rotation/adapters/redisRefreshCheckRuns.ts) · [refreshCheck.ts](src/rotation/application/scheduling/refreshCheck.ts) · [hourly.ts](src/maintenance/application/hourly.ts) · [jobs.ts](src/maintenance/application/jobs.ts)

<details>
<summary>Evidence and regression tests</summary>

- [hourly.test.ts](src/maintenance/application/hourly.test.ts): "still attempts all steps when %s fails"
- [hourly.test.ts](src/maintenance/application/hourly.test.ts): "does not count a returned migration failure or unreadable backup as a completed check"
- [refreshCheck.runs.test.ts](src/rotation/application/scheduling/refreshCheck.runs.test.ts): "warns of the hourly run missed since the run before, naming both times"
- [schedulerRefreshJobs.test.ts](src/rotation/adapters/schedulerRefreshJobs.test.ts): "replaces the hourly refresh check with one at minute 43 of every hour, leaving other jobs alone"
- [refreshRules.test.ts](src/rotation/domain/refreshRules.test.ts): "finds none between runs about an hour apart, a little late or delivered twice"
- [refreshRules.test.ts](src/rotation/domain/refreshRules.test.ts): "finds a run missed between two runs two hours apart, due an hour after the first"

</details>

## Moderators

### Form choices describe the action on the post that exists

A configured slot reserves a position. It cannot tell a form whether the current post is pinned or locked. Pausing and plain deletion leave existing posts alone. With no live post, End now marks the thread ended and Delete removes its settings. Neither should offer to act on a post. Check the moderator’s current permissions again on confirmation.

**Implementation** · [deleteForm.ts](src/ui/threads/lifecycle/deleteForm.ts) · [lifecycleForms.ts](src/ui/threads/lifecycle/lifecycleForms.ts) · [importText.ts](src/ui/threads/imports/importText.ts)

- [reviewer.integration.test.ts](tests/reviewer.integration.test.ts): "checks access at confirmation and follows a paused draft through retirement on %s"
- [deleteForm.test.ts](src/ui/threads/lifecycle/deleteForm.test.ts): "offers no ending first for %s"
- [lifecycleForms.test.ts](src/ui/threads/lifecycle/lifecycleForms.test.ts): "keeps the final note on offer for a thread without a live post, so ending it erases nothing"

### Persistent problems alert once until recovery

For persistent failures, claim the alert before sending modmail. Suppress repeats while the problem continues and release the latch when it clears. Keep refresh failure latches separate by thread. A provisional claim expires after ten minutes if the send never completes. A fresh displacement or rejected wiki revision is a distinct event.

**Implementation** · [alertOnce.ts](src/notifications/application/alertOnce.ts) · [redisAlertLatch.ts](src/notifications/adapters/redisAlertLatch.ts) · [refreshFailures.ts](src/rotation/application/scheduling/refreshFailures.ts)

<details>
<summary>Evidence and regression tests</summary>

- [alertOnce.test.ts](src/notifications/application/alertOnce.test.ts): "delivers only one concurrent claim"
- [alertOnce.test.ts](src/notifications/application/alertOnce.test.ts): "releases only failures before delivery"
- [refreshFailures.test.ts](src/rotation/application/scheduling/refreshFailures.test.ts): "sends nothing while an earlier alert about the thread config stands"
- [rotation.outcome.test.ts](src/rotation/application/rotation.outcome.test.ts): "re-arms the thread config's failure alert once its refresh succeeds"
- [backup.test.ts](src/configuration/application/backups/backup.test.ts): "alerts moderators once when the hourly write fails too, and lets the next failure alert again once one succeeds"
- [migrations.test.ts](src/configuration/application/migration/migrations.test.ts): "stops at a failure, alerts once, leaves the rest for the next run, and never throws"

</details>

### Read-only information remains available on each client

Declare display text with `shownText`. On the web give the paragraph enough lines. At the route boundary move it into the description for Reddit’s native apps. Preserve the input fields and identity selects. Never cut a whole list to fit one client. Bound an individual long problem or refresh error where needed.

Tests check the returned form structure. Check actual desktop and phone rendering with long lists and long values before relying on a layout change.

**Implementation** · [shownText.ts](src/ui/shared/shownText.ts) · [clientLayout.ts](src/server/clientLayout.ts) · [app.ts](src/server/app.ts) · [eslint/architecture.mjs](eslint/architecture.mjs)

<details>
<summary>Evidence and regression tests</summary>

- [shownText.test.ts](src/ui/shared/shownText.test.ts): "is shownText's, or an identity select, on the %s form"
- [shownText.apps.test.ts](src/ui/shared/shownText.apps.test.ts): "keeps no read-only text field, and every other field, on the %s form"
- [clientLayout.test.ts](src/server/clientLayout.test.ts): "moves read-only text into the description for %s"
- [clientLayout.integration.test.ts](tests/clientLayout.integration.test.ts): "gives the help topic in the description to %s"
- [readBoundaries.test.ts](tests/readBoundaries.test.ts): "a disabled paragraph built outside src/ui/shared/shownText.ts"
- [statusForm.lists.test.ts](src/ui/status/statusForm.lists.test.ts): "shows every line of a long list"

</details>

## Security

### Least privilege

Use the app account with Reddit `scope: "user"` and Redis. Keep outbound HTTP disabled. No action should impersonate the requesting moderator. Any additional permission needs a concrete use and a review of the data it exposes.

**Implementation** · [devvit.json](devvit.json)

<details>
<summary>Evidence and regression tests</summary>

- [devvitConfig.test.ts](tests/devvitConfig.test.ts): "grants only the permissions the app uses, with no web view, outbound HTTP or outside endpoint" (it fails on any change to `devvit.json`, so each is deliberate)

</details>

### One surface

Serve only the POST routes declared in the manifest. An unknown path or method receives 404. Keep the menu and form handlers internal. The Web server has no public endpoint or custom post web view.

**Implementation** · [app.ts](src/server/app.ts) · [uiRoutes.ts](src/server/uiRoutes.ts)

<details>
<summary>Evidence and regression tests</summary>

- [app.test.ts](src/server/app.test.ts): "answers %s %s, which devvit.json does not declare, with HTTP 404"
- [devvitConfig.test.ts](tests/devvitConfig.test.ts): "declares %s, which the server serves"

</details>

### Moderators only

Match the request user ID against the current subreddit’s moderator listing before reading managed data. A moderator with no permissions can still open Status and Help. Require Everything or Posts again on every management request. Status must never repair state, schedule work or alert moderators.

**Implementation** · [authoriseManager.ts](src/access/application/authoriseManager.ts) · [redditModerators.ts](src/access/adapters/redditModerators.ts) · [threadAccess.ts](src/ui/threads/forms/threadAccess.ts) · [status.ts](src/ui/status/status.ts)

<details>
<summary>Evidence and regression tests</summary>

- [redditModerators.test.ts](src/access/adapters/redditModerators.test.ts): "identifies a moderator by the request's user ID, with their name and permissions from the listing"
- [redditModerators.test.ts](src/access/adapters/redditModerators.test.ts): "does not take an entry with the caller's name but another user ID for theirs"
- [threads.test.ts](src/ui/threads/threads.test.ts): "refuses %s to a caller who is not a moderator, before reading anything"
- [threads.test.ts](src/ui/threads/threads.test.ts): "refuses %s to a moderator without the Everything or Posts permission, before reading anything"
- [pinToSlot.test.ts](src/ui/pins/pinToSlot.test.ts): "refuses a caller who is not a moderator before reading anything"
- [status.test.ts](src/ui/status/status.test.ts): "refuses a caller who is not a moderator before looking anything up"
- [threadStatus.test.ts](src/rotation/application/status/threadStatus.test.ts): "reads a thread config's live post, comments against its cap, refresh status and handover, and only reads"
- [moderatorAccess.integration.test.ts](tests/moderatorAccess.integration.test.ts): "allows reading but refuses changes with %s"
- [moderatorAccess.integration.test.ts](tests/moderatorAccess.integration.test.ts): "rechecks Posts on a valid Pause all confirmation after the moderator loses it"

</details>

### Untrusted input

Narrow request data from `unknown`. Treat even disabled fields as input. Check target IDs against this subreddit, the live post against the current mapping, actions against the thread’s current state and revision IDs against the backup page’s recent list. Page names are fixed. Check paste size before parsing YAML and refuse anchors and aliases. A fingerprint identifies a version and grants no permissions.

**Implementation** · [requestBodies.ts](src/server/requestBodies.ts) · [threadTokens.ts](src/ui/threads/fields/threadTokens.ts)

<details>
<summary>Evidence and regression tests</summary>

- [requestBodies.threads.test.ts](src/server/requestBodies.threads.test.ts): "read every field of %s mistyped body as absent"
- [threadTokens.test.ts](src/ui/threads/fields/threadTokens.test.ts): "read %s as no thread"
- [lifecycle.rotateNow.test.ts](src/rotation/application/management/lifecycle.rotateNow.test.ts): "rotates nothing, and reads no post, when the live post is no longer the one the form showed"
- [importing.test.ts](src/configuration/application/backups/importing.test.ts): "reads only a revision the backup page lists"
- [importing.test.ts](src/configuration/application/backups/importing.test.ts): "refuses a paste over 500,000 characters before parsing it"

</details>

### No detail in responses

Log an unexpected failure through `observed`, with the handler and elapsed time. Return a fixed failure response. Keep stack traces, raw exceptions, YAML excerpts and nested causes out of unexpected failure reports, HTTP responses, logs, modmail and new refresh records. Use [diagnostics](src/diagnostics/index.ts) for the category and a numeric service code when available. Preserve fixed recovery advice about titles, full highlights and uncertain Reddit writes. Validation feedback and the authorised moderator’s refresh status have their own wording.

**Implementation** · [observed.ts](src/server/observed.ts) · [app.ts](src/server/app.ts)

<details>
<summary>Evidence and regression tests</summary>

- [observed.test.ts](src/server/observed.test.ts): "logs an operation and numeric service code without copying an exception or cause"
- [app.test.ts](src/server/app.test.ts): "answers a handler's failure with a bare HTTP 500, after logging it"
- [app.uiRoutes.test.ts](src/server/app.uiRoutes.test.ts): "answers a failure of $path with a fixed message and no detail, after logging it"

</details>

### Repeated delivery changes state once

On a replay, compare the intended effect with current state. Recognise a completed change, validate the original post and make recorded steps resumable. Test the second delivery after success and the next delivery after interruption. Apply the [uncertain write checks](#rotations-and-endings-finish-after-failures) when Reddit may have accepted a submission.

**Implementation** · [changeThreadConfigs.ts](src/configuration/application/editing/changeThreadConfigs.ts) · [triggers.ts](src/server/triggers.ts)

**Replay tests** · [routes](tests/routes.integration.test.ts) · [management](tests/management.integration.test.ts) · [threads routes](tests/threadRoutes.integration.test.ts) · [lifecycle](tests/lifecycle.integration.test.ts)

<details>
<summary>Evidence and regression tests</summary>

- [changeThreadConfigs.test.ts](src/configuration/application/editing/changeThreadConfigs.test.ts): "answers a repeated submission of %s as repeated, writing nothing"
- [restore.test.ts](src/configuration/application/backups/restore.test.ts): "leaves eleven running definitions on the wiki for review"
- [migrations.test.ts](src/configuration/application/migration/migrations.test.ts): "runs nothing a second time"
- [retirement.integration.test.ts](tests/retirement.integration.test.ts): "moves the config page's thread configs into the app once, however often it is delivered"

</details>

### Deleting a post removes its title from change history

Status and conflict notices use at most the latest 50 changes from the past 30 days, even between hourly checks. Both a new write and the hourly check trim the sorted set. Failed deletion cleanup queues only IDs. A deleted note cannot be resubmitted to finish an interrupted retirement. Text edits record lengths. Pin changes can include titles, including a displaced post’s title.

Keep a fallback expiry on `ChangeHistory` and `PendingDeletionIds` so an inactive installation can clear them even if hourly delivery stops. Add each new entry and its set’s expiry in one transaction. Allow one second beyond 30 days because Redis expiry takes whole seconds and the cutoff is inclusive. Continue pruning individual entries by score. In the hourly check, give a persistent set from an older build only the time left for its newest member. Watch the set and leave a newer writer’s deadline alone. During title cleanup, add the redacted copies before removing the originals so the set keeps its expiry even with a single entry.

On deletion, re-read references while holding the thread lock. Clear only the deleted ID’s mapping, comment cap and references. If a previous post disappears between recording its successor and updating the live mapping, preserve the successor and its slot so the next refresh finishes the handover without publishing again. Remove the copied title from every matching post reference in stored history, including displaced posts, both sides of a rotation and one-post edits. Keep the moderator, time, action and post ID. Leave unrelated titles and moderator-written templates alone.

Use the thread name and ID for a known app post. Capture the thread name for each managed post in a pin change while its ID is still known. Fall back to `[deleted post t3_456]` for other or unidentified posts. Never infer authorship from a title. Retry a conflicting write against fresh history so concurrent deletions cannot restore one another’s titles.

**Implementation** · [deletedPost.ts](src/changes/domain/deletedPost.ts) · [redisChangeHistory.ts](src/changes/adapters/redisChangeHistory.ts) · [pinToSlot.ts](src/highlights/application/pinToSlot.ts) · [deletions.ts](src/rotation/application/cleanup/deletions.ts) · [changeText.ts](src/ui/status/changeText.ts)

<details>
<summary>Evidence and regression tests</summary>

- [historyExpiry.integration.test.ts](tests/historyExpiry.integration.test.ts): "expire after thirty days without another write or hourly check"
- [historyExpiry.integration.test.ts](tests/historyExpiry.integration.test.ts): "redacting the only title keeps the original expiry"
- [historyExpiry.integration.test.ts](tests/historyExpiry.integration.test.ts): "a new change and retry survive the previous deadline"
- [historyExpiry.integration.test.ts](tests/historyExpiry.integration.test.ts): "pruning older stores sets the deadline from the newest member without renewing it"
- [redisChangeHistory.test.ts](src/changes/adapters/redisChangeHistory.test.ts): "does not reapply a stale deadline after a concurrent add aborts EXEC"
- [ownTextRetention.integration.test.ts](tests/ownTextRetention.integration.test.ts): "does not name an expired editor in a settings conflict before pruning"
- [redisChangeHistory.test.ts](src/changes/adapters/redisChangeHistory.test.ts): "adds the change scored by its time, then drops changes past 30 days and beyond the last 50"
- [forgetDeletedPost.integration.test.ts](tests/forgetDeletedPost.integration.test.ts): "forgets a deleted live post and its comment cap, keeping the others"
- [forgetDeletedPost.integration.test.ts](tests/forgetDeletedPost.integration.test.ts): "removes a displaced post's title from storage while keeping the moderator action and the other post"
- [forgetDeletedPost.integration.test.ts](tests/forgetDeletedPost.integration.test.ts): "keeps the thread name and ID across edits and rotations after the live post has changed"
- [forgetDeletedPost.integration.test.ts](tests/forgetDeletedPost.integration.test.ts): "recognises an older pin from its live post ID before forgetting it"
- [forgetDeletedPost.integration.test.ts](tests/forgetDeletedPost.integration.test.ts): "uses the same thread name in an older pin and a one-post edit for the same ID"
- [highlights.integration.test.ts](tests/highlights.integration.test.ts): "status identifies a managed pin after rotation and treats a lookalike post as unknown"
- [redisChangeHistory.test.ts](src/changes/adapters/redisChangeHistory.test.ts): "retries a conflicting deletion without restoring the other title"

</details>

### Supply chain

Install from the lockfile with dependency scripts blocked. Pin workflow actions to commit SHAs. Treat high and critical npm findings as CI failures. Inspect the built server map for the expected entry and accidental Blocks code. This check alone cannot assess every bundled dependency.

**Implementation** · [package-lock.json](package-lock.json) · [.github/dependabot.yml](.github/dependabot.yml)

<details>
<summary>Evidence and regression tests</summary>

- [test.yml](.github/workflows/test.yml)
- [checkServerBundle.mjs](scripts/checkServerBundle.mjs)

</details>

## Live state

### Live state keeps its names

Preserve the exact Redis keys, value shapes, stored reason codes, task names, refresh payload field `configName` and wiki paths across upgrades. A rename needs a migration for installed subreddits. Each newly scheduled refresh carries a unique `deliveryId`. Exclude the running delivery from pending work by thread name and delivery ID. Keep other deliveries even at the same time. For a named job without an ID, exclude only untagged refreshes for that thread. A job without a thread name can come from an older release. Keep that path until the legacy jobs are accounted for.

[Agent guidance](AGENTS.md#live-state) links the stores. The live-state test fixes the public names independently of the adapters. Updating both sides of a test without a migration would hide orphaned data.

**Implementation** · [redisLivePosts.ts](src/rotation/adapters/redisLivePosts.ts) · [redisMigrationLog.ts](src/configuration/adapters/redisMigrationLog.ts) · [schedulerRefreshJobs.ts](src/rotation/adapters/schedulerRefreshJobs.ts) · [schedulerBackupJobs.ts](src/configuration/adapters/schedulerBackupJobs.ts)

<details>
<summary>Evidence and regression tests</summary>

- [liveState.test.ts](tests/liveState.test.ts): "are kept: %s names %s", for every name, from a list that changes only with a migration.
- Each adapter's tests use its names literally too, as [redisLivePosts.test.ts](src/rotation/adapters/redisLivePosts.test.ts): "saves a handover as JSON in the PendingHandovers hash"

</details>
