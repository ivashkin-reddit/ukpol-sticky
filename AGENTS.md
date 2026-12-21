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
3. Handlers call use cases through ports built in [the composition root](src/composition/index.ts). Read each Reddit post and subreddit once per request where possible. Keep caches request-local and run independent calls together. Await required work before responding. Schedule durable background work explicitly, as for `WriteBackupPage`.
4. [observed.ts](src/server/observed.ts) records unexpected failures. Keep responses free of internal details. Use failures-only observation for high-volume events, with the use case logging the action it actually took.

## Architecture

> A capability-aligned modular monolith, using domain-driven design for module boundaries and hexagonal architecture for internal separation of concerns.

The [contributor guide](CONTRIBUTING.md#architecture) maps the request and import directions. Keep a single bounded context for managed threads. Give each rule one owner. Keep `src/` free of loose files.

[Access](src/access/index.ts) is independent. The [Reddit adapter](src/access/adapters/redditModerators.ts) identifies the caller and the [permission rule](src/access/domain/permissions.ts) decides whether they may manage posts. Among the remaining capabilities, imports go only through an earlier module’s `index.ts`, in this order.

| Module                                      | Owns                                                                |
| ------------------------------------------- | ------------------------------------------------------------------- |
| [notifications](src/notifications/index.ts) | Moderator alerts, modmail and suppression of repeats                |
| [changes](src/changes/index.ts)             | Change history, including entries queued on an existing transaction |
| [highlights](src/highlights/index.ts)       | Slots, labels, placement and displacement                           |
| [configuration](src/configuration/index.ts) | Thread settings, validation, writes, backups, Import and migrations |
| [rotation](src/rotation/index.ts)           | Live posts, handovers, endings, locks, refreshes and their status   |

Keep pure decisions in the owning module’s `domain/` and contracts in `ports.ts`. Group related use cases [by workflow](CONTRIBUTING.md#workflows-inside-a-capability). Rotation separates publication, scheduling, management, status and cleanup. Configuration separates backups and migration. Use direct internal imports. Reserve `index.ts` for callers outside the module. Add Devvit calls behind an adapter with the smallest context it needs from [platform](src/platform/index.ts). Wire the adapter only in composition. A single implementation still belongs behind its port.

When an earlier module needs a later one, the caller owns the port. Highlights takes `ManagedPostLock` from rotation. Configuration takes `ThreadRefreshes` from rotation. Rotation saves endings through `ThreadConfigChanges` and the same configuration change path as moderators. Follow those examples to avoid import cycles. Domain imports from other capabilities are type-only. Update [capability rules](eslint/architecture.mjs) and [their tests](tests/architecture.test.ts) together.

Treat the [server](src/server/) and [menus](src/ui/) as inbound adapters. Server routes use each menu’s `index.ts`. Thread actions use forms and fields. Shared rendering must stay independent of workflows. Only [composition](src/composition/index.ts) builds outbound adapters. Use the owning capability’s public queries for stored data. Register inbound dependencies in [the UI and server rules](eslint/inbound.mjs) with [positive and negative examples](tests/inboundArchitecture.test.ts).

## Form wording

For a changed field or action, update the form, [prompts](src/ui/shared/fieldPrompts.ts), [Help](src/ui/help/helpTopics.ts) and the README together. Say what saving does in at most three short sentences. Name the next form when a choice opens one. Preserve Help’s exact section names and order in the README.

- Register new forms in `EVERY_FORM` in [formViews.ts](tests/support/formViews.ts). Use [shownText](src/ui/shared/shownText.ts) for display text. [clientLayout.ts](src/server/clientLayout.ts) moves it to the description for native clients. Cut a single oversized error, never the list. Check long forms on desktop and mobile, including iOS.
- Read disabled selects through [threadTokens.ts](src/ui/threads/fields/threadTokens.ts) as untrusted input. Revalidate the current thread, post, allowed action or backup revision. Reddit sends a blank number as 0. Keep 0 available to mean unset on optional numeric inputs.
- Keep the form’s original values available for [conflict merging](src/ui/threads/fields/threadMerge.ts). A redisplayed form must retain the moderator’s edits while exposing concurrent changes. Check a stale submission as well as a second delivery of a successful one.

## Changing a thread config

1. Update `ThreadConfig` and the Ajv schema in [threadConfig.ts](src/configuration/domain/threadConfig.ts), [field checks](src/configuration/domain/threadConfigChecks.ts) and any [whole-list rules](src/configuration/domain/listProblems.ts). An empty YAML value becomes null. Reflect allowed nulls in the type. An enum can exclude null.
2. Check [normalisation](src/configuration/domain/withoutUnset.ts), [change planning](src/configuration/domain/threadChange.ts), [history](src/configuration/domain/changeEntry.ts) and [backup order](src/configuration/domain/backupFormat.ts). Preserve an older stored list and backup in tests if the format changes.
3. Carry the setting through [fields](src/ui/threads/fields/threadFields.ts), [layouts](src/ui/threads/fields/threadFieldLayouts.ts), [settings](src/ui/threads/fields/threadSettings.ts) and the relevant form reader. Test a save that edits a different field. Rebuilding a thread from a partial form must preserve hidden settings, notes and lifecycle flags.
4. Update the prompt, topic, guide and YAML examples. Exercise preview, commit and a backup round trip. Keep [changeThreadConfigs](src/configuration/changePath.ts) the sole writer. Verify no-op, conflicting and repeated saves.

## Rotations finish after failures

For previews and saves use the same change plan. Compute dates with the rotation rules. Keep month rules calendar-based and title formatting in UTC. Test the live comment cap beyond 28 days.

Use [the thread lock](src/rotation/publication/lockedRefresh.ts) when changing a managed live post. A failed lock acquisition must leave the post alone. After publishing, put new steps in `finishHandover` in [threadRefresh.ts](src/rotation/publication/threadRefresh.ts). Check the recorded progress or Reddit state first. Follow [ending.ts](src/rotation/publication/ending.ts) for retirement without a replacement. Test a retry after each new side effect.

Claim a pending write in [redditWrite.ts](src/rotation/publication/redditWrite.ts) before submitting any new post or note. Keep the returned ID until the handover or ending stores it. Missing acknowledgements require [moderator review](src/rotation/management/reconcileWrite.ts). Never guess by title. A pause can stop an unsubmitted post. Preserve in-flight work and distinguish the automatic three-post limit from a manual rotation.

When changing scheduling, distinguish per-thread jobs from the hourly registration. Read [refresh rules](src/rotation/domain/refreshRules.ts) and [the Web adapter](src/rotation/adapters/schedulerRefreshJobs.ts). Both job types schedule first. Snapshot previous hourly IDs before registering a replacement and never cancel the accepted ID. Test rejected replacements separately. Preserve the fallback for a legacy job with no `configName`.

## Live state

[The independent inventory](tests/liveState.test.ts) fixes the Redis names, prefixes, reason codes, scheduler names, job payload field and backup page. Inspect the actual records before changing a reader or writer.

- Settings, backup state and migration progress live in [configuration adapters](src/configuration/adapters/). The original `stickymgr/config` and its revision markers still matter to upgrades. `stickymgr/backup` holds the mod-only YAML history.
- [Rotation adapters](src/rotation/adapters/) own applied versions, pins, live posts, own-text markers, pending work, locks, refresh records and old records still needed for upgrade.
- Keep `PendingRedditWrites`, `PublicationWindow:`, `PendingDeletionIds`, `DeletedPost:` and the `hold` refresh reason in the live-state inventory. Exercise cleanup on an idle installation and keep raw records out of errors.
- [Change history](src/changes/adapters/redisChangeHistory.ts) uses a sorted set. Route new post references through [deletion cleanup](src/changes/domain/deletedPost.ts). Test that the stored title disappears and Status retains only the appropriate thread name or deletion label and ID. [Composition](src/composition/index.ts) names the alert latches.

A rename or incompatible schema needs a migration. Append a stable ID to `migrationsFor` in [triggers.ts](src/server/triggers.ts). Keep previous IDs in order. Exercise an old installation, a failure and retry, and a fresh install. Check [earlier release fixtures](tests/earlierReleases.integration.test.ts). Never change the inventory alone to silence a failure.

## Tests and dependencies

- Unit-test decisions with port fakes. For adapters and handlers use exact typed contexts from [tests/support](tests/support/), without assertions that cast away type errors. Use [the harness](tests/support/devvitHarness.ts) for real adapters and route integration. Its simulated highlights and moderation cannot prove Reddit delivery or rendering.
- Assert exact calls or inspect `mock.lastCall`. Asymmetric Vitest matchers leak `any`. Review ESLint fixes to mock assertions because a rewritten zero-argument expectation can change the test.
- Prettier owns formatting. Keep zero-warning lint. A workaround has a `WORKAROUND:` block with `cause`, `blocked`, `fix` and `until`. Use the `"//"` field in package.json. The only suppression is `eslint-disable-next-line` with a reason after `--`.
- Pin `@devvit/web`, `@devvit/start`, `@devvit/test` and `devvit` to one exact version together (currently 0.15.8). Check installed declarations against [Devvit docs](https://developers.reddit.com/docs/llms.txt). Import clients from `@devvit/web/server` and trigger types and ID helpers from `@devvit/web/shared`. Alias PascalCase helpers descriptively. For type-only enums see [wikiPermissions.ts](src/configuration/adapters/wikiPermissions.ts).
- Keep TypeScript on 6.0.x until the lint tooling supports 7. Recheck `tsc -p tsconfig.json --skipLibCheck false` before removing the declaration workaround. Review the CLI overrides in [package.json](package.json), lockfile and server source map with every SDK upgrade. Devvit 0.15.8 still pins protobufjs 7.6.5 and the minimal runtime reaches the server. Check actual bundled modules separately from the audit count.
- Keep install scripts blocked. Use targeted dependency updates. Avoid `npm audit fix --force` and check proposed Devvit versions against the npm `latest` tag. The old `devvit@1.0.0` placeholder is a downgrade.

## Logs and live verification

Use `console.log` for activity, `console.warn` for handled bad input and `console.error` for a failure needing investigation. Include the reason and relevant thread name, post, revision or job ID. Avoid raw user content. Moderators rely on Status and modmail. A missing log line cannot prove a failure. Compare stored runs, scheduled jobs and actual posts.

Before playtesting, uploading or publishing, check the project name, target, any `DEVVIT_SUBREDDIT` override and whether a timed soak is running. The shared target is r/ukpol_megabot_dev. A new build can replace the candidate. Follow the maintainer’s access limits. For visual checks, request screenshots when browser access is unavailable.

Before a release, rehearse the in-place upgrade with uploaded builds on a test subreddit. Record the installed version, actual next hourly run and rotation, pins, notes, locks and backup. Write the release runbook from that evidence. Upgrade r/ukpolitics only at the maintainer’s scheduled time with their explicit go-ahead.

## Private project records

Keep plans, research, release notes for internal use and diagnostic captures in the main checkout's ignored `docs/` repository. All worktrees share it. Find the main checkout in the first entry of `git worktree list --porcelain`. Use that checkout's `docs/` even when a linked worktree has no local shortcut. Read its README before saving records.

Check for `docs/.git` before running Git there. Stage and commit records separately with `git -C <main-checkout>/docs`. Never add those files, the directory link or a submodule to the application repository. Keep public documentation such as the moderator guide with the application.

## Git

Commits are authored and committed as `ivashkin-reddit <ivashkin.r@pm.me>`; pushes and `gh` calls run as the `ivashkin-reddit` GitHub account. Local hooks enforce this: when one rejects, correct the identity and retry.
