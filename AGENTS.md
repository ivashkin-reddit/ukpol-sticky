# Working on Sticky Manager

This checkout is the **Devvit Web** version of `ukpol-megabot`. Moderators use Reddit’s native menus and forms. The older Blocks release takes settings from a wiki. Check the branch, working tree and [manifest](devvit.json) before editing or copying a fix between them. An npm package version alone cannot identify a deployed build.

## Start with the affected behaviour

- For a moderator task, start at the [guide](README.md) and use [the glossary](CONTEXT.md) for names in code, forms, logs and modmail.
- Before changing a handler, permission, stored value, live post, refresh or alert, read the relevant [invariants and regression cases](INVARIANTS.md). Preserve the guarantees. A change to a guarantee is the maintainer’s decision. Update citations with any file or test title you move.
- For data collection, retention, new services or a change in who can act, compare [Privacy](PRIVACY.md) and [Terms](TERMS.md) with the actual implementation. Keep both plain and short. This is a spare-time moderation tool.
- Reproduce bugs at the nearest public boundary. Finish with the complete [local workflow](CONTRIBUTING.md#run-locally) on Node 26. [CI](.github/workflows/test.yml) is authoritative. Include the audit, both TypeScript projects, both test suites, lint, formatting, build and bundle check. Report any Reddit-only checks separately.

## Request path

1. [devvit.json](devvit.json) declares each internal POST. [app.ts](src/server/app.ts) serves triggers and scheduled tasks through [triggers.ts](src/server/triggers.ts), and menus and forms through [uiRoutes.ts](src/server/uiRoutes.ts). Register a new route in the manifest, matching route list and [manifest test](tests/devvitConfig.test.ts).
2. [requestContext.ts](src/server/requestContext.ts) builds the context per request. Narrow JSON from `unknown` in [requestBodies.ts](src/server/requestBodies.ts). Each moderator handler must verify the caller before reading managed data. Use the [caller lookup](src/access/ports.ts) for Status and Help, `authoriseManager` for thread management and Pin to slot. An empty permissions list can belong to a real moderator.
3. [Composition](src/composition/index.ts) binds [menu operations](src/composition/menus.ts) and [jobs and events](src/composition/jobs.ts) per request. Give each handler its own operations. Keep raw clients and outbound ports private. Read each Reddit post and subreddit once per request where possible. Keep caches request-local and run independent calls together. Await required work before responding. Schedule durable background work explicitly, as for `WriteBackupPage`.
4. [observed.ts](src/server/observed.ts) records unexpected failures. Keep responses free of internal details. Use failures-only observation for high-volume events, with the use case logging the action it actually took.

## Architecture

> A capability-aligned modular monolith, using domain-driven design for module boundaries and hexagonal architecture for internal separation of concerns.

Keep one managed-threads bounded context. Use the [ownership and import table](CONTRIBUTING.md#import-directions) to choose the capability and the [request paths](CONTRIBUTING.md#how-a-request-runs) to find its callers. Keep `src/` free of loose files.

- [Access](src/access/index.ts) decides who may act. [Moderation](src/moderation/index.ts) coordinates start review, Pause all and plain deletion checks. [Configuration](src/configuration/index.ts) owns lifecycle rules and commits the list. [Rotation](src/rotation/index.ts) owns live posts and supplies preview facts. Render them in [Threads](src/ui/threads/forms/previewText.ts).
- [Highlights](src/highlights/index.ts) decides placement and displacement. [Changes](src/changes/index.ts) owns history, retention and redaction. [Notifications](src/notifications/index.ts) delivers alerts and suppresses repeats.
- [Maintenance](src/maintenance/index.ts) orders install, upgrade and scheduled work. Its only cross-capability imports are Configuration types. Bind operations in [composition](src/composition/jobs.ts). Comments and deletion events go directly to Rotation through `bindEvents`.

Use a capability’s `index.ts` from other capabilities. Inside it, import concrete files directly. Keep pure decisions in `domain/`, related use cases in [application workflows](CONTRIBUTING.md#workflows-inside-a-capability) and external contracts in `ports.ts`. Supply observations, clock values and identity explicitly. Domain imports from another capability are type-only, with one shared value for [highlight capacity](src/highlights/limits.ts). Configuration’s [codecs](src/configuration/codecs/) own YAML and schema checks. [Evaluation](src/configuration/application/evaluate.ts) supplies those checks and backup size to the domain. The [applied settings adapter](src/rotation/adapters/redisAppliedThreadConfigs.ts) reads the persisted format through [the codec entry point](src/configuration/codecs/index.ts). Other cross-module adapter imports are type-only.

Keep Devvit operations in adapters with narrow [platform](src/platform/index.ts) types. Build adapters only in [composition](src/composition/ports.ts). When a dependency would create a cycle, the caller owns the port. Highlights uses `ManagedPostLock`, configuration uses `ThreadRefreshes` and rotation saves endings through `ThreadConfigChanges`.

Treat the [server](src/server/) and [menus](src/ui/) as inbound adapters. HTTP uses menu entry points and composition. Menus use type-only composition imports, bound operations and `views.ts` for pure helpers and read models. Keep shared rendering independent of workflows. Never pass the raw context through to a form. Keep Status and Help [read-only](src/composition/menus.test.ts). Project nested reader methods and post data in [queries.ts](src/composition/queries.ts). Bind each Threads route through [threadForms.ts](src/composition/threadForms.ts). Keep the general settings writer out of handlers. Test the runtime keys alongside their TypeScript contracts.

Change [module and workflow permissions](eslint/layers.mjs), [capability rules](eslint/architecture.mjs) and [inbound rules](eslint/inbound.mjs) with the relevant [architecture](tests/architecture.test.ts) and [edge](tests/inboundArchitecture.test.ts) examples. Check original names and paths in [readBoundaries.mjs](eslint/readBoundaries.mjs) and test aliases, types and wildcard access in [readBoundaries.test.ts](tests/readBoundaries.test.ts). Prove allowed and forbidden paths, including type-only imports and re-exports.

## Form wording

For a changed field or action, update the form, [prompts](src/ui/shared/fieldPrompts.ts), [Help](src/ui/help/helpTopics.ts) and the README together. Say what saving does in at most three short sentences. Name the next form when a choice opens one. Preserve Help’s exact section names and order in the README.

- Register new forms in `EVERY_FORM` in [formViews.ts](tests/support/formViews.ts). Use [shownText](src/ui/shared/shownText.ts) for display text. [clientLayout.ts](src/server/clientLayout.ts) moves it to the description for native clients. Cut a single oversized error, never the list. Check long forms on desktop and mobile, including iOS.
- Decode thread, live post, lifecycle and Import tokens through [threadTokens.ts](src/ui/threads/fields/threadTokens.ts) and treat disabled selects as untrusted input. Revalidate the current thread, post, allowed action or backup revision. Reddit sends a blank number as 0. Keep 0 available to mean unset on optional numeric inputs.
- Bind End now and both deletion choices to the live post shown, including an explicit absence. Keep the post check inside the watched change path. Reject older confirmations that lack this information.
- Keep the form’s original values available for [conflict merging](src/ui/threads/fields/threadMerge.ts). A redisplayed form must retain the moderator’s edits while exposing concurrent changes. Keep the version used for the merge even if a newer read supplies live post details. Check a stale preview, a save during redisplay and a second delivery of a successful save.

## Changing a thread config

1. Update [ThreadConfig](src/configuration/domain/threadConfig.ts), the [Ajv schema](src/configuration/codecs/schema.ts), [field checks](src/configuration/domain/threadConfigChecks.ts) and any [whole-list rules](src/configuration/domain/listProblems.ts). An empty YAML value becomes null. Reflect allowed nulls in the type. An enum can exclude null.
2. Check [normalisation](src/configuration/domain/withoutUnset.ts), [change planning](src/configuration/domain/threadChange.ts), [history](src/configuration/domain/changeEntry.ts) and [backup order](src/configuration/codecs/backupFormat.ts). Preserve an older stored list and backup in tests if the format changes.
3. Carry the setting through [fields](src/ui/threads/fields/threadFields.ts), [layouts](src/ui/threads/fields/threadFieldLayouts.ts), [settings](src/ui/threads/fields/threadSettings.ts) and the relevant form reader. Test a save that edits a different field. Rebuilding a thread from a partial form must preserve hidden settings, notes and lifecycle flags.
4. Update the prompt, topic, guide and YAML examples. Exercise preview, commit and a backup round trip. Keep [changeThreadConfigs](src/configuration/application/editing/changeThreadConfigs.ts) the sole writer. Verify no-op, conflicting and repeated saves.

## Rotations finish after failures

For previews and saves use the same change plan. Moderation decides whether an Add or Edit starts a thread. [Restoration](src/configuration/application/restoration/) owns import choices and rechecks the selected source. Leave field placement, wire tokens and navigation with the forms. Keep the [rehearsal YAML](tests/fixtures/rotation-rehearsal.yaml) generic and run `npm run test:rehearsal` after changing its fields. Never import it over a running soak. Compute dates with the rotation rules. Keep month rules calendar-based and title formatting in UTC. Test the live comment cap beyond 28 days.

Take the managed thread lock first, then [reserve the highlights](src/highlights/application/highlightSession.ts) before choosing an inherited slot or changing the list. Reuse the same session through the handover. Older handovers can lack a target slot. [Recover an inherited position](src/rotation/application/publication/livePostPins.ts) before unpinning, and keep the recorded post and note IDs. On contention, a scheduled job rechecks current settings. Never replay a manual pin, forced rotation or recovery choice. Keep [overlapping jobs](tests/overlappingPins.integration.test.ts) covered.

Use [the thread lock](src/rotation/application/publication/lockedRefresh.ts) when changing a managed live post. A failed lock acquisition must leave the post alone. After publishing, put new steps in `finishHandover` in [threadRefresh.ts](src/rotation/application/publication/threadRefresh.ts). Check the recorded progress or Reddit state first. Follow [ending.ts](src/rotation/application/publication/ending.ts) for retirement without a replacement. Test a retry after each new side effect.

Claim a pending write in [redditWrite.ts](src/rotation/application/publication/redditWrite.ts) before submitting any new post or note. Keep the returned ID until the handover or ending stores it. Missing acknowledgements require [moderator review](src/rotation/application/management/reconcileWrite.ts). Never guess by title. A pause can stop an unsubmitted post. Preserve in-flight work and distinguish the automatic three-post limit from a manual rotation.

When changing scheduling, distinguish per-thread jobs from the hourly registration. Read [refresh rules](src/rotation/domain/refreshRules.ts) and [the Web adapter](src/rotation/adapters/schedulerRefreshJobs.ts). Both job types schedule first. Snapshot previous hourly IDs before registering a replacement and never cancel the accepted ID. Test rejected replacements separately. Keep the legacy paths for jobs without `configName` or `deliveryId`. Give every new one-off refresh a fresh `deliveryId`. Pass it through the handler so the adapter excludes the running delivery from pending work even when Devvit starts it early.

Route a pause through [pauseRefreshes](src/rotation/application/scheduling/refreshSchedule.ts). Preserve timely retries for accepted work. The [hourly check and Status](src/rotation/application/readPublicationWindow.ts) share the same assessment of missing jobs. Test [a pause during recovery](tests/pausedRecovery.integration.test.ts) and verify that an unknown result still waits for a moderator.

## Live state

[The independent inventory](tests/liveState.test.ts) fixes the Redis names, prefixes, reason codes, scheduler names, job payload fields and backup page. Inspect the actual records before changing a reader or writer.

- [Maintenance](src/maintenance/adapters/redisUpgradeLock.ts) owns the two-minute `AppUpgradeLock`. Only its owner runs the upgrade. Wait for every parallel schedule write before releasing it. For named jobs and the hourly check, capture the old IDs before registration and cancel only those IDs after acceptance. Cover [overlapping upgrades](tests/overlappingUpgrade.integration.test.ts) and check the actual queue after a failure.
- Settings, backup state and migration progress live in [configuration adapters](src/configuration/adapters/). The original `stickymgr/config` and its revision markers still matter to upgrades. `stickymgr/backup` holds the mod-only YAML history. Keep setup content and its revision reason generic until Reddit confirms permissions. Detect setup by content on preview and confirmation. Older setup revisions can share a label with the first saved list.
- Keep `WebConfigSaved` in the same Redis transaction as each settings change outside the old config page. Check it under the list watch before a final wiki revision replaces settings. Rehearse a pause during a failed wiki read and a concurrent save during a retry.
- [Rotation adapters](src/rotation/adapters/) own applied versions, recorded slot choices, live posts, own-text markers, pending work, locks, refresh records and old records still needed for upgrade. [Editor cleanup](src/rotation/application/cleanup/historyMaintenance.ts) must check the edit records themselves. A handover can move the live mapping before it retires the outgoing post.
- [Highlights adapters](src/highlights/adapters/) read and change Reddit’s actual pin order. Keep `HighlightLock`, `PendingRedditWrites`, `PublicationWindow:`, `PendingDeletionIds`, `DeletedPost:` and the `hold` refresh reason in the live-state inventory. Exercise cleanup on an idle installation and keep raw records out of errors.
- Apply the [history cutoff](src/changes/domain/changeRules.ts) on reads. A busy thread can delay hourly cleanup. Use [visibleOwnText](src/rotation/application/visibleOwnText.ts) for forms, logs and restoring a refused edit. Keep the edit time and protection when the editor’s name expires.
- [Change history](src/changes/adapters/redisChangeHistory.ts) uses a sorted set. Write the idle expiry in the same transaction as the entry. Preserve it when redacting titles. Check both the per-entry cutoff and [expiry without the hourly job](tests/historyExpiry.integration.test.ts). Route new post references through [deletion cleanup](src/changes/domain/deletedPost.ts). Test that the stored title disappears and Status retains only the appropriate thread name or deletion label and ID. [Composition](src/composition/ports.ts) names the alert latches.

A rename or incompatible schema needs a migration. Append a stable ID to `migrationsFor` in [jobs.ts](src/maintenance/application/jobs.ts). Keep previous IDs in order. Exercise an old installation, a failure and retry, and a fresh install. Check [earlier release fixtures](tests/earlierReleases.integration.test.ts). Never change the inventory alone to silence a failure.

## Tests and dependencies

- Unit-test decisions with port fakes. For adapters and handlers use exact typed contexts from [tests/support](tests/support/), without assertions that cast away type errors. Use [the harness](tests/support/devvitHarness.ts) for real adapters and route integration. Its simulated highlights and moderation cannot prove Reddit delivery or rendering.
- Assert exact calls or inspect `mock.lastCall`. Asymmetric Vitest matchers leak `any`. Review ESLint fixes to mock assertions because a rewritten zero-argument expectation can change the test.
- Prettier owns formatting. Keep zero-warning lint. A workaround has a `WORKAROUND:` block with `cause`, `blocked`, `fix` and `until`. Use the `"//"` field in package.json. The only suppression is `eslint-disable-next-line` with a reason after `--`.
- Pin `@devvit/web`, `@devvit/start`, `@devvit/test` and `devvit` to one exact version together (currently 0.15.9). Check installed declarations against [Devvit docs](https://developers.reddit.com/docs/llms.txt). Import clients from `@devvit/web/server` and trigger types and ID helpers from `@devvit/web/shared`. Alias PascalCase helpers descriptively. For type-only enums see [wikiPermissions.ts](src/configuration/adapters/wikiPermissions.ts).
- Keep TypeScript on 6.0.x until the lint tooling supports 7. Recheck `tsc -p tsconfig.json --skipLibCheck false` before removing the declaration workaround. Review the CLI overrides in [package.json](package.json), lockfile and server source map with every SDK upgrade. Devvit 0.15.9 pins protobufjs 7.6.6. Verify `npm audit --omit=dev` and the actual bundled modules separately from the full audit count. The CLI supplies patched isomorphic-git and ws versions directly. Recheck the two remaining overrides, tmp for external-editor and parse5 for jsdom.
- Keep install scripts blocked. Use targeted dependency updates. Avoid `npm audit fix --force` and check proposed Devvit versions against the npm `latest` tag. The old `devvit@1.0.0` placeholder is a downgrade.

## Logs and live verification

Use `console.log` for activity, `console.warn` for handled bad input and `console.error` for a failure needing investigation. Include the reason and relevant thread name, post, revision or job ID. Use [failureKind](src/diagnostics/index.ts) at reporting boundaries. Keep raw thrown values, causes, YAML excerpts and stacks out of logs, modmail and stored refresh errors. Add a regression with distinctive private input when changing a reporting path. Moderators rely on Status and modmail. A missing log line cannot prove a failure. Compare stored runs, scheduled jobs and actual posts.

Before playtesting, uploading or publishing, check the project name, target, any `DEVVIT_SUBREDDIT` override and whether a timed soak is running. The shared target is r/ukpol_megabot_dev. A new build can replace the candidate. Follow the maintainer’s access limits. For visual checks, request screenshots when browser access is unavailable.

Before a release, rehearse the in-place upgrade with uploaded builds on a test subreddit. Record the installed version, actual next hourly run and rotation, pins, notes, locks and backup. Write the release runbook from that evidence. Upgrade r/ukpolitics only at the maintainer’s scheduled time with their explicit go-ahead.

## Private project records

Keep plans, research, release notes for internal use and diagnostic captures in the main checkout's ignored `docs/` repository. All worktrees share it. Find the main checkout in the first entry of `git worktree list --porcelain`. Use that checkout's `docs/` even when a linked worktree has no local shortcut. Read its README and current work register before planning a release. Update the register and the affected moderator, contributor and agent documentation alongside behaviour changes.

Check for `docs/.git` before running Git there. Stage and commit records separately with `git -C <main-checkout>/docs`. Never add those files, the directory link or a submodule to the application repository. Keep public documentation such as the moderator guide with the application.

## Git

Author and commit as `ivashkin-reddit <ivashkin.r@pm.me>`. Ensure pushes and `gh` calls run as the `ivashkin-reddit` GitHub account. Local hooks enforce this: when one rejects, correct the identity and retry.
