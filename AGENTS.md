# AGENTS.md

Devvit Web (Reddit developer platform) app that creates, stickies and rotates managed threads for /r/ukpolitics. Moderators manage it from the subreddit's mod menu, "Sticky Manager threads"; [README.md](README.md) is the moderator-facing reference.

## Done

A change is done when every step in [.github/workflows/test.yml](.github/workflows/test.yml) passes locally, and it keeps every guarantee in [INVARIANTS.md](INVARIANTS.md). Read it before changing stored state, live posts, refreshes, a handler or an alert; a change that moves or renames what it cites updates the citation.

Behaviour on Reddit is verified on the test subreddit, r/ukpol_megabot_dev (devvit.json's `dev.subreddit`), where anything may break: `npx devvit playtest` while developing, and before each release a rehearsal of the production upgrade with uploaded builds, from which the release's runbook is written. Production, r/ukpolitics, is upgraded only by following that runbook, at a time the user schedules and with their go-ahead. Name what each step exercises.

## Devvit

- Docs: <https://developers.reddit.com/docs/llms.txt>. They lag the code; where they disagree with the `.d.ts` files under `node_modules/@devvit/`, the installed types win.
- This is a Devvit Web app: a Node server that Devvit calls over HTTP. [devvit.json](devvit.json) declares each trigger, scheduled task, menu item and form with its `/internal/` endpoint, and [src/server/app.ts](src/server/app.ts) serves exactly those routes: a trigger or task runs one handler in [src/triggers.ts](src/triggers.ts), and a menu item or form one of the mod UI's, listed in [src/server/uiRoutes.ts](src/server/uiRoutes.ts). A new one takes an entry in `devvit.json`, a route in `app.ts` or `uiRoutes.ts`, and the matching change to [tests/devvitConfig.test.ts](tests/devvitConfig.test.ts).
- `npm run build` bundles the server with Vite and `@devvit/start` into `dist/server/index.cjs`; `devvit upload` and `devvit playtest` build through `devvit.json`'s `scripts`.
- `@devvit/web`, `@devvit/start`, `@devvit/test` and `devvit` are pinned to one exact version and upgrade together.
- Devvit's clients (`reddit`, `redis`, `scheduler`) and the request `context` import from `@devvit/web/server`; thing-ID helpers (`T1`, `T3`, `T5`, `isT3`, …) and trigger payload types from `@devvit/web/shared`. The helpers are PascalCase functions, which `new-cap` rejects as calls, so import them under descriptive names (`T3 as asPostId`).
- A Reddit API call takes about 100 ms (spikes to about 900), Redis about 5 and the app's own work a few, measured in December 2026, so a mod UI click's wait is its Reddit calls made one after another. Make each once per request and the independent ones together, and leave the rest to a job: Devvit runs the server only until the response, so nothing runs after it. Some calls hide others: `getCurrentUsername` fetches the user, `getModerators().all()` makes two calls, and a post's or subreddit's highlight methods need a `getPostById` or `getCurrentSubreddit` first, which [redditHighlights.ts](src/highlights/adapters/redditHighlights.ts) reads once per request.
- `@devvit/web/server` re-exports `@devvit/reddit`'s models as types only. A TS1485 error on a Devvit enum means it has no runtime value; `MODS_ONLY` in [src/configuration/adapters/wikiPermissions.ts](src/configuration/adapters/wikiPermissions.ts) shows the workaround.

## Architecture

A modular monolith with one bounded context, managed threads, built as ports and adapters. [CONTEXT.md](CONTEXT.md) is the glossary. Name code, logs and modmail with its terms.

- The modules under `src/`, in dependency order, are `notifications`, `changes`, `highlights`, `configuration` and `rotation`. Each imports only modules before it, and only through their `index.ts`; that file's header comment says what the module owns.
- A later module can still serve an earlier one through a port, which `composition.ts` wires:
    - `highlights` declares `ManagedPostLock`, which `rotation` implements (`holdLivePostLock`), so a moderator's pin never interleaves with a rotation;
    - `configuration` declares `ThreadRefreshes`, which `rotation` implements ([threadRefreshes.ts](src/rotation/threadRefreshes.ts)), so a saved change requests, stops and forgets refreshes and drops a live post's own text;
    - neither earlier module imports `rotation`.
- `rotation` changes thread configs only through `configuration`'s change path, behind its own port `ThreadConfigChanges`: the endings it makes on its own (a sunset, a one-off thread's limit) and the lifecycle actions' saves. `composition.ts` wires it to `changeThreadConfigs`, building configuration's ports when it is called, as they hold rotation ports of their own for the refreshes a change requests; `configurationPortsOver` builds them for both, so neither builder is used before it is defined.
- Inside a module, dependencies point inward:
    - `domain/` holds pure rules that take what they need as arguments.
    - The module root holds the use cases, and `ports.ts` holds the interfaces they need from outside.
    - `adapters/` implement those ports over Devvit, typed by the narrow context types in [src/platform/index.ts](src/platform/index.ts).
- The edge is the files directly under `src/` and the server in `src/server/`. [app.ts](src/server/app.ts) routes each request to a handler in [triggers.ts](src/triggers.ts) or the mod UI, with a context [requestContext.ts](src/server/requestContext.ts) builds for that request. Each handler gets ports from [composition.ts](src/composition.ts), the only code that builds adapters, and calls use cases; the rules stay in the modules.
- A new Devvit capability takes three steps: a port in the module's `ports.ts`, an adapter in its `adapters/`, and wiring in `composition.ts`.
- [eslint/architecture.mjs](eslint/architecture.mjs) enforces all of this with eslint-plugin-boundaries, and [tests/architecture.test.ts](tests/architecture.test.ts) checks that each rule still fires. A new module joins `MODULE_ORDER` there. A new rule gets a case in the test.
- **The mod UI** is mod-only menu items and forms, served as UI routes in [app.ts](src/server/app.ts) that answer with what Reddit's UI shows next.
    - The status ([status.ts](src/status.ts)) first identifies the caller through the moderator listing ([moderators.ts](src/moderators.ts)): the entry whose ID is the request's `userId`, read from the whole listing, since filtering it by name would need another Reddit call for the name on every request. Any moderator counts, one with no permissions included; `getModPermissionsForSubreddit` cannot tell such a moderator from a user who is not one.
    - The check reads the request's context directly, as `triggers.ts` reads `appSlug`: who is asking is the edge's question, not a module's port.
    - It then calls `configuration`'s `getThreadConfigsStatus` and `changes`' `readLatestChanges` together and, with the thread configs that read, `rotation`'s `getThreadStatuses`; [statusForm.ts](src/statusForm.ts) lays out the form.
    - A management route (Pin to slot and the threads menu's) checks the caller with `authoriseManager` ([moderators.ts](src/moderators.ts)), a moderator with the `all` or `posts` permission from the same listing entry; each words its own refusal.
    - "Pin to slot" ([pinToSlot.ts](src/pinToSlot.ts)), a post menu item and its form, then reads the post from Reddit as this subreddit's. Its menu calls `highlights`' `describeHighlights` and `rotation`'s `findManagingThread`; its form calls `highlights`' `pinToSlot`, which records each change in the change history. [pinForm.ts](src/pinForm.ts) lays out the form and [pinText.ts](src/pinText.ts) words its answers.
    - "Sticky Manager threads" ([threads.ts](src/threads.ts)), a subreddit menu item, and its ten forms each have a handler beside it (`editThread.ts`, `editTexts.ts`, `editLivePostText.ts`, `deleteThread.ts`, `endNow.ts`, `rotateNow.ts`, `addThread.ts`, `importThreads.ts`); End now, Rotate now and End it first call `rotation`'s lifecycle use cases ([lifecycle.ts](src/rotation/lifecycle.ts): `endThreadNow`, `rotateThreadNow`, `endThenDelete`), which act in the request under the thread's lock and are recorded as a refresh is; [threadViews.ts](src/threadViews.ts) opens each form from a fresh read, and [threadAnswers.ts](src/threadAnswers.ts) answers every change that was not saved. Devvit forms have no hidden fields, so a form carries what it was opened for (a thread and its fingerprint, a live post, an import summary) in a disabled one-option select ([threadTokens.ts](src/threadTokens.ts)), which its handler reads as untrusted and finds again in stored state. Reddit's client submits a number field left empty as 0, so a number field that may be left empty takes no 0: [requestBodies.ts](src/server/requestBodies.ts) reads 0 as left empty, and the harness's form bodies send 0 for one. The thread and text forms also carry a short fingerprint of each field as opened, so a form shown again after another moderator's change is merged ([threadMerge.ts](src/threadMerge.ts)): fields the moderator left as opened show the change, and fields they changed keep their values. The `*Forms.ts` and `*Form.ts` files lay the forms out; `threadText.ts`, `lifecycleText.ts` and `importText.ts` word them.
    - "Sticky Manager help" ([help.ts](src/help.ts)), a subreddit menu item and its form, and the threads form's Help choice show short plain-text topics ([helpTopics.ts](src/helpTopics.ts)), laid out by [helpForm.ts](src/helpForm.ts). Any moderator may read them, identified as the status identifies them. Help reads nothing stored, writes nothing, and navigates only to the full guide's fixed URL, the README on the app's directory page.
    - **The change path.** Every change to the thread configs (a form's save, an import, a restore, the move off the config page, an ending) goes through `configuration`'s `changeThreadConfigs` ([changePath.ts](src/configuration/changePath.ts)): it watches the stored list, checks what the request expected (a thread's fingerprint, or the list's), plans the change with the pure `planChange`, and commits the list and its change history entry in one transaction, retrying a conflict. Its follow-ups (refreshes through `ThreadRefreshes`, the backup page's write, the over-ten alert) start together, since none needs another's result and the threads a change refreshes, stops and forgets are never the same; each logs a failure rather than throw it, and the hourly check catches them up. The backup page is written by a job of its own (`BackupWrites`, the `WriteBackupPage` task), so a save's answer never waits for the wiki's three calls.
- Planned features already have places: Slack is a second adapter for `NotifyModerators`, chosen in `composition.ts`.

These choices are deliberate. Revisit one only when the user asks:

- **One context.** `configuration` and `rotation` are modules of one context, not two: a thread config's schedule and comment cap mean the same to both, so a translation between them would map each term onto itself. Configuration becomes its own context, with a translation at its interface, only once something edits thread configs in a shape rotation does not share.
- **Ports with one adapter.** Each port has a single adapter, and the ports still earn their place. They keep storage layouts and Devvit's API out of use cases and their tests; the move from Blocks to Devvit Web changed only adapters and wiring.
- **Rules stay with their capability.** Rotation rules live in `rotation/domain/` and config checks in `configuration/domain/`. A domain module shared by both would take each rule away from the module that owns it.

## Logs

`console` is Devvit's only log channel. `devvit logs <subreddit>` streams it, and only developers can see it, so moderators learn of problems through moderator alerts instead.

- Use `console.error` for a failure someone must look into, `console.warn` for bad input the app handled (a refused or conflicting form, an event missing a field), and `console.log` for normal activity.
- Write messages in CONTEXT.md's terms, and name the thread config and the post, revision or job involved.
- The log stream is lossy: `devvit logs` can silently drop lines, as it did with a rotation's last two lines in November 2026. So:
    - **The reason travels with the event.** A line carries what an operator needs to read it alone: a rotation names why it happened, and a scheduled refresh names what it is for.
    - **Restate what monitoring relies on.** The hourly refresh check logs each thread config's next refresh, warns again while more than ten run, and retries a backup page that is behind, logging the write or its failure, so a lost line costs at most an hour.
    - **A missing line proves nothing.** Confirm on Reddit, or in stored state, that a step happened or failed. The hourly refresh check records each of its runs (`recordRefreshCheckRun`), and the next run warns of any it missed; the status shows its last run and the runs it missed, so a missing minute-43 line is checked there.
- [src/server/app.ts](src/server/app.ts) runs every handler through `observed` ([src/observed.ts](src/observed.ts)), which logs each failure with the handler's name and duration; the route then answers HTTP 500 with no detail. A handler that fires for every comment or post in the subreddit is registered as "failures only"; its use cases log what they change.

## Live state

These hold state in every subreddit the app is installed on:

- Redis key strings, in:
    - `configuration`'s adapters: [redisConfigStore.ts](src/configuration/adapters/redisConfigStore.ts), [redisBackupState.ts](src/configuration/adapters/redisBackupState.ts) and [redisMigrationLog.ts](src/configuration/adapters/redisMigrationLog.ts);
    - `rotation`'s: [redisAppliedThreadConfigs.ts](src/rotation/adapters/redisAppliedThreadConfigs.ts), [redisLivePosts.ts](src/rotation/adapters/redisLivePosts.ts) (own text and `PendingEndings` included), [redisRefreshCheckRuns.ts](src/rotation/adapters/redisRefreshCheckRuns.ts), [redisRefreshStatus.ts](src/rotation/adapters/redisRefreshStatus.ts) (with its stored reason codes, `end` and `ending` among them), [redisRetiredRefreshRecords.ts](src/rotation/adapters/redisRetiredRefreshRecords.ts) and [redisThreadLocks.ts](src/rotation/adapters/redisThreadLocks.ts);
    - `changes`': [redisChangeHistory.ts](src/changes/adapters/redisChangeHistory.ts);
    - [composition.ts](src/composition.ts), for the alert latches, one per thread config for failed refreshes.
- Scheduler job names and each refresh job's `configName` data, in [schedulerRefreshJobs.ts](src/rotation/adapters/schedulerRefreshJobs.ts) and [schedulerBackupJobs.ts](src/configuration/adapters/schedulerBackupJobs.ts), and as task names in `devvit.json`.
- The wiki page `stickymgr/backup` ([wikiBackupPage.ts](src/configuration/adapters/wikiBackupPage.ts)), whose every revision Import may read.

They keep their names ([INVARIANTS.md](INVARIANTS.md#live-state-keeps-its-names)). A migration is a `Migration` in [src/triggers.ts](src/triggers.ts)'s list, after the others; `AppliedMigrations` records each by its ID, so an ID never changes, and the upgrade and the hourly check run each one not yet recorded. `LastRevision`, `LastRejectedRevision`, the retired refresh records and the wiki page `stickymgr/config` are read only by the upgrade's migrations; keep them until every installation is on 2.x.

## Security

The security guarantees (least privilege, one surface, moderators only, untrusted input, no detail in responses, repeated delivery, supply chain) are in [INVARIANTS.md](INVARIANTS.md#security). A new route, form field or permission keeps each of them.

## Config fields

A thread config field lives in five places that change together:

- the `ThreadConfig` interface and the ajv `threadConfigsSchema` in [src/configuration/domain/threadConfig.ts](src/configuration/domain/threadConfig.ts), with the one written form `withoutUnset` gives it in [threadChange.ts](src/configuration/domain/threadChange.ts);
- the thread and add forms: their fields in [src/threadFields.ts](src/threadFields.ts) and [src/threadFieldLayouts.ts](src/threadFieldLayouts.ts), read back in [src/threadSettings.ts](src/threadSettings.ts);
- its prompt in [src/fieldPrompts.ts](src/fieldPrompts.ts), and the help topic that covers it in [src/helpTopics.ts](src/helpTopics.ts);
- the field order of the backup page in [backupFormat.ts](src/configuration/domain/backupFormat.ts);
- the README's rules and reference table.

A thread form's save rebuilds the thread config from its name, its texts and the settings it carries (`edit` in [threadChange.ts](src/configuration/domain/threadChange.ts)), so a field the thread form does not show is dropped unless `ThreadSettings` carries it (as the lifecycle marks `ended` and `sunset` are) or the `edit` keeps it from the stored config (as `endNote` and `finalNote` are).

A key left empty in YAML parses as null, and ajv admits null for every optional property whose schema allows it, so a new optional field is typed `| null` unless its `enum` excludes null. Stored thread configs are re-validated on every read, so a schema change is bound by two guarantees in [INVARIANTS.md](INVARIANTS.md#stored-thread-configs): an unreadable list never reads as empty, and stored data stays readable across releases.

## Form wording

Every field and choice a moderator can change has standing help, from [src/fieldPrompts.ts](src/fieldPrompts.ts), written for a moderator new to Sticky Manager: what it does and what saving it changes, in CONTEXT.md's terms, in at most three short sentences. A choice that opens another form names it, and each form's description opens with what the form is for. [src/fieldPrompts.test.ts](src/fieldPrompts.test.ts) fails for a field with no help; a new form joins `EVERY_FORM` in [tests/support/formViews.ts](tests/support/formViews.ts).

A change to what a form does changes three things together: its prompts in `fieldPrompts.ts`, its help topic in [src/helpTopics.ts](src/helpTopics.ts), and the README's common tasks and reference. Tests check that each topic stays short and that the README section it names exists, in the topics' order; only a review can check that the prose agrees.

Read-only text (a list, a status value, a help topic) is declared with `shownText` in [src/shownText.ts](src/shownText.ts): a disabled paragraph as tall as its lines, which the web shows whole. Reddit's apps draw any disabled paragraph at one fixed size without scrolling, so the UI route edge moves read-only text into the form's description for them ([src/server/clientLayout.ts](src/server/clientLayout.ts), from Devvit's `devvit-user-agent` header). A form never asks which client it is on, and never builds a disabled text field itself: a `no-restricted-syntax` rule in [eslint/architecture.mjs](eslint/architecture.mjs) refuses one. Cut one long item (a config problem, a refresh failure) with `cut`; never a whole list. Check a new layout on the iOS app as well as desktop: only a playtest shows what a client draws.

## Strictness

- Prettier owns formatting: `npm run format` writes it, CI runs `npm run format:check`. ESLint carries no formatting rules (eslint-config-prettier), and [.gitattributes](.gitattributes) keeps LF line endings so the check also passes on Windows checkouts.
- [eslint.config.mjs](eslint.config.mjs) starts from every rule (ESLint `all`, typescript-eslint `all` plus its strict and stylistic typed presets, import-x, regexp, eslint-comments, vitest `all`); the files in [eslint/](eslint) tighten them by concern and turn a rule off only with its reason beside it. A dependency upgrade can add rules; fix their findings as part of the upgrade.
- Every suppression or workaround carries a `WORKAROUND:` block (`cause`, `blocked`, `fix`, `until`) directly above it (in `package.json`, which has no comments, in a `"//"` key beside it); `grep -rn "WORKAROUND:" --exclude-dir=node_modules .` is the ledger. The only allowed directive is `eslint-disable-next-line` with a `--` reason.
- Adapters take narrow context types ([src/platform/index.ts](src/platform/index.ts) and the `*Context` types beside each adapter) that name only the Devvit methods they call, and Devvit Web's clients satisfy them ([src/server/requestContext.ts](src/server/requestContext.ts) is the compile-time proof). Tests build exact typed fakes from [tests/support](tests/support), with no `as` casts. Use-case tests fake ports (`fakeRotationPorts.ts`, `fakeConfigurationPorts.ts`). Adapter and edge tests fake the Devvit context (`fakeDevvitContext.ts`); route tests (`src/server/app.test.ts`) mock the handlers. Integration tests (`tests/*.integration.test.ts`) run the real adapters on Devvit's in-memory harness, through `composition.ts`, and `tests/routes.integration.test.ts` runs the routes there too. The harness does not implement highlights or moderation calls (lock, distinguish, comments), so [harnessHighlights.ts](tests/support/harnessHighlights.ts) and [harnessModeration.ts](tests/support/harnessModeration.ts) stand in for them, keeping what they do in the harness's Redis.
- vitest's asymmetric matchers (`expect.any`, `expect.objectContaining`) are typed `any`, which the unsafe-`any` rules reject; assert exact arguments, or read `mock.lastCall`.
- `eslint --fix` on tests rewrites `toHaveBeenCalled()` and `toHaveBeenCalledTimes(1)` into `toHaveBeenCalledWith()` and `toHaveBeenCalledExactlyOnceWith()`, which assert the mock received no arguments. Write the expected arguments by hand instead.

## Dependencies

- TypeScript stays on 6.0.x until `typescript-eslint`'s peer range admits 7 (`@vitest/eslint-plugin` also needs ≥6).
- Security fixes: `npm audit fix`, and Devvit upgrades to its `latest` dist-tag. `npm audit fix` also moves unrelated packages within their ranges; to keep a fix to the advisory, `npm update` only the vulnerable packages. `npm audit fix --force` breaks the project: it installs `devvit@1.0.0`, a 2022 placeholder, and downgrades ESLint. Dependabot sometimes proposes the same downgrade; close those PRs.
- `package.json` overrides three packages the Devvit CLI pins to patched releases: `tmp` under `external-editor` (from the CLI's `inquirer`), and `isomorphic-git` and `ws` under `@devvit/cli`. Its `//` key holds a WORKAROUND block for each.
- As of 2026-12-18 the remaining audit findings are moderate. Check the lockfile and `dist/server/index.cjs.map` on each upgrade.
    - `@devvit/protos@0.15.2` pins `protobufjs@7.6.5`. The server bundles its minimal reader and writer. The app's HTTP routes take JSON, with no direct protobuf decoding or reflected `Any.fromObject` conversion in our handlers. Recheck [wire decoding](https://github.com/advisories/GHSA-85hq-9rm8-3w8q) and [Any conversion](https://github.com/advisories/GHSA-vr58-973w-rrxh) with the next Devvit upgrade. Both fixes are in 7.6.6.
    - `semver` (GHSA-rfgr-cjwv-66j6) is in the development tools, absent from the server sourcemap.
    - `minimatch` below 11.0.1 (GHSA-g3hv-75wg-m249) and up to 11.0.7 (GHSA-c859-jr93-m5j4), and no consumer accepts 11 yet. ESLint, typescript-eslint and `eslint-plugin-import-x` ask for ^9 or ^10, and the Devvit CLI's `filelist` for ^5.
    - `glob@7` (GHSA-c6wh-w8c3-cv3g), and `minimatch` with it, come from Devvit's `twirp-ts` through `dot-object`, whose command-line tool alone loads them. None of the three is in the server bundle, as its sourcemap shows (`grep -E "node_modules/(minimatch|glob|dot-object)/" dist/server/index.cjs.map` finds nothing).
    - 11 drops what `import-x` and `glob@7` rely on (`makeRe`, and the regular expressions in `Minimatch.set`), so an override would break them. Recheck on each upgrade.
- npm reports blocked install scripts for `esbuild`, `protobufjs` and `core-js`. Build and tests work without them; leave them unapproved.
- On Windows, `npm ci` fails with EPERM while an editor's ESLint server has loaded `@unrs/resolver-binding-*/*.node` (the import resolver's native module). Stop the ESLint server, or close the editor, first.

## Git

Commits are authored and committed as `ivashkin-reddit <ivashkin.r@pm.me>`; pushes and `gh` calls run as the `ivashkin-reddit` GitHub account. Local hooks enforce this: when one rejects, correct the identity and retry.
