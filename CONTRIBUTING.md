# Contributing to Sticky Manager

Sticky Manager is a spare-time Reddit moderation project based on [fsvreddit/ukpol-sticky](https://github.com/fsvreddit/ukpol-sticky). Small, focused changes are easiest to review. Start with the [moderator’s guide](README.md) to see what someone using the app should experience.

## Report a problem

Open a [GitHub issue](https://github.com/ivashkin-reddit/ukpol-sticky/issues). Say what you tried, what you expected and what happened. For a form, include the Reddit client and the last button pressed. For a missed rotation, include the schedule, approximate UTC time and what Status showed for the last refresh and hourly check.

Issues are public. Use made-up thread names and remove private links, moderator names and wiki contents. For personal data or a sensitive report, contact the developer on Reddit via the [app page](https://developers.reddit.com/apps/ukpol-megabot).

## Run locally

Use Node.js 26 and npm. Check which branch you’re on. This guide covers the **Devvit Web** version with a Node server, Hono routes and Reddit’s native forms. You can run all local checks without a Reddit login.

```sh
npm ci
npm audit --audit-level=high
npm run typecheck
npm run test
npm run test:integration
npm run lint
npm run format:check
npm run build
npm run check:bundle
```

These are the [CI checks](.github/workflows/test.yml). The last two build `dist/server/index.cjs` and inspect its source map for the server entry and accidental Blocks imports. Keep the lockfile and npm’s install script protections. On Windows, an `EPERM` on an `@unrs` binary during installation can mean the editor’s ESLint server still has it open.

While iterating, run a single file with `npx vitest --run tests/threadConflicts.integration.test.ts`. Use `npm run format` for formatting and review the diff before committing.

## Architecture

> A capability-aligned modular monolith, using domain-driven design for module boundaries and hexagonal architecture for internal separation of concerns.

Sticky Manager ships as one Devvit app. **Managed threads** is one bounded context. A comment cap, a live post and a rotation mean the same thing to the editor and the scheduler. Choose the module that owns the decision, then follow the request from the outside in.

### How a request runs

The [Web server](src/server/index.ts) receives a POST declared in [devvit.json](devvit.json). [Hono](src/server/app.ts) selects a route. The server reads the payload and asks [composition](src/composition/index.ts) for the operations that route needs. These are runtime calls. The import rules below explain how the code stays independent of Devvit.

```text
server/
  uiRoutes.ts    bindHelp     -> ui/help       caller and community
                 bindStatus   -> ui/status     caller and queries
                 bindPin      -> ui/pins       checks and one pin command
                 bindThreads  -> ui/threads    one operation set per form
  triggers.ts    bindEvents   -> rotation      comments and deletions
                 bindJobs     -> maintenance   install, upgrade and scheduled work
```

Follow a **Save and resume** from [Threads](src/ui/threads/index.ts). The handler checks the caller and reads the submitted fields. [Moderation](src/moderation/application/reviewStart.ts) uses Configuration’s change plan and asks Rotation for [preview facts](src/rotation/application/status/preview.ts). The [form](src/ui/threads/forms/previewText.ts) renders those facts. On confirmation the app checks them again. [Configuration](src/configuration/application/editing/changeThreadConfigs.ts) commits the settings and history together, then requests follow-up work. [Rotation](src/rotation/application/rotation.ts) takes the thread lock before changing a live post.

An **hourly check** takes a different path. [Maintenance](src/maintenance/application/hourly.ts) runs the steps supplied by [composition](src/composition/jobs.ts). It records the start, prunes history and retries deletion cleanup, runs pending migrations, checks refreshes, catches up the backup and checks the running count. A failed step leaves the others a chance to run. Only a successful pass advances the completion time.

### Import directions

The eight capabilities below sit alongside five supporting directories. `server/` and `ui/` handle input and presentation. `composition/` connects use cases to adapters. [platform/](src/platform/index.ts) defines the narrow Devvit types those adapters need. [diagnostics/](src/diagnostics/index.ts) classifies failures for logs and alerts. It takes no dependencies and stays outside domain rules. Keep the root of `src/` free of loose files.

| Capability                                  | Decision it owns                                                    | Allowed dependencies                              |
| ------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------- |
| [Access](src/access/index.ts)               | Who may view and manage threads                                     | None                                              |
| [Notifications](src/notifications/index.ts) | How to deliver alerts and suppress repeats                          | None                                              |
| [Changes](src/changes/index.ts)             | Which actions to retain, redact and display                         | None                                              |
| [Highlights](src/highlights/index.ts)       | How to place a post and check displacement                          | Changes                                           |
| [Configuration](src/configuration/index.ts) | Which settings are valid and how changes, backups and imports apply | Changes, Notifications                            |
| [Rotation](src/rotation/index.ts)           | When to publish, hand over, end and recover live posts              | Configuration, Changes, Highlights, Notifications |
| [Moderation](src/moderation/index.ts)       | Start review, Pause all, text edits and guarded deletion            | Configuration, Rotation                           |
| [Maintenance](src/maintenance/index.ts)     | Which steps run on install, upgrade and each hourly check           | Configuration types                               |

Test a [delayed wiki move](tests/retirement.integration.test.ts) when changing how settings are committed. A moderator can pause a thread before an interrupted upgrade finishes. Apply the last wiki edit only if it cannot overwrite a change already saved in Web.

**Inside a capability**, add only the layers it needs. [Maintenance](src/maintenance/) coordinates operations supplied through a port. Its [Redis adapter](src/maintenance/adapters/redisUpgradeLock.ts) gives one upgrade delivery at a time control of the installation. [Rotation](src/rotation/adapters/schedulerRefreshJobs.ts) owns job replacement. It records the previous IDs before registering a replacement, then cancels those IDs after acceptance. Test [overlapping upgrades](tests/overlappingUpgrade.integration.test.ts) when changing either path.

- `application/` combines decisions and calls ports. Use the public `index.ts` of a dependency in the table. Import local files directly within a capability. Keep `ports.ts` independent of the use cases that call it.
- `domain/` takes time, identity and observations as arguments. It can use types from a declared dependency. The one shared value is [highlight capacity](src/highlights/limits.ts) for Highlights, Configuration and Rotation. Keep parsing and storage formats in Configuration’s [codecs](src/configuration/codecs/). [Evaluation](src/configuration/application/evaluate.ts) supplies validation and backup size to the planning rules.
- `adapters/` implement the capability’s ports. Return data and expose explicit commands, as in [Reddit posts](src/rotation/adapters/redditPosts.ts). Cross-capability imports here are type-only except for the [applied settings reader](src/rotation/adapters/redisAppliedThreadConfigs.ts), which uses the [configuration codec](src/configuration/codecs/index.ts).
- Only [composition](src/composition/ports.ts) builds outbound adapters. When a call would introduce a cycle, the caller defines the port. Configuration asks for `ThreadRefreshes` and composition supplies Rotation’s implementation. Highlights asks for `ManagedPostLock` so Rotation can recheck ownership under the thread lock.

**At the edge**, [server routes](src/server/uiRoutes.ts) import menu entry points and the public composition interface. Each [menu binding](src/composition/menus.ts) limits what the handler can do. UI code takes operation types from composition, display models and pure helpers from capability `views.ts` files, and Devvit form types from `@devvit/web/shared`. Keep live clients out of the UI. [Query bindings](src/composition/queries.ts) project nested methods and plain post data. [Thread form bindings](src/composition/threadForms.ts) select the operations for each route. [Read boundaries](eslint/readBoundaries.mjs) check original names and paths even when an import or export is renamed.

[Threads](src/ui/threads/) dispatches to creation, editing, lifecycle, imports and recovery. Workflows reuse forms and fields. Forms can use fields. Two specific links connect workflows. Creation checks [backup recovery](src/ui/threads/imports/recovery.ts) and editing opens [lifecycle confirmations](src/ui/threads/lifecycle/lifecycleViews.ts). [Shared rendering](src/ui/shared/) stays independent of the workflows.

### Workflows inside a capability

The table lists which other workflows each one can import. They can all use their own module’s domain, ports and shared helpers.

| Within rotation                                                              | May use                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------- |
| [Publication and handover](src/rotation/application/publication/)            | Its own steps                               |
| [Scheduling and hourly checks](src/rotation/application/scheduling/)         | Publication                                 |
| [Refresh coordinator](src/rotation/application/rotation.ts)                  | Publication and scheduling                  |
| [Moderator actions and write recovery](src/rotation/application/management/) | The coordinator, publication and scheduling |
| [Status and previews](src/rotation/application/status/)                      | Shared reads and decisions only             |
| [Deletion and history cleanup](src/rotation/application/cleanup/)            | Shared helpers only                         |

[Status and hourly checks](src/rotation/application/readPublicationWindow.ts) share a recovery decision. The hourly path can request work. Status reports the actual pending deadline, a missing or expired recheck, or an unfinished write.

| Within Configuration                                      | May use                                                                |
| --------------------------------------------------------- | ---------------------------------------------------------------------- |
| [Editing](src/configuration/application/editing/)         | The running count check after committing the list and its change entry |
| [Health](src/configuration/application/health/)           | Its own checks, including unreadable-settings alerts                   |
| [Queries](src/configuration/application/queries/)         | Shared evaluation and read operations only                             |
| [Backups](src/configuration/application/backups/)         | Its own page and revision operations                                   |
| [Restoration](src/configuration/application/restoration/) | The backup readers and the settings writer                             |
| [Migration](src/configuration/application/migration/)     | Backups, the settings writer and the running count check               |

[Configuration](src/configuration/application/configProblemWording.ts) describes validation failures. The [form](src/ui/threads/forms/problemField.ts) places each failure beside the appropriate field. [Changes](src/changes/index.ts) owns the history shared across capabilities. [Editing](src/configuration/application/editing/describeConfigSave.ts) describes a settings save and the work it planned.

Unit tests can reach their own module’s internals. For integration tests use public interfaces, adapters and the harness. Import another module’s `ports.ts` only for types in tests. For a new dependency, check [the module and workflow map](eslint/layers.mjs), [the capability rules](eslint/architecture.mjs) and [inbound rules](eslint/inbound.mjs). Add an allowed and a forbidden example to the matching architecture suite. Run `npx vitest --run tests/architecture.test.ts tests/inboundArchitecture.test.ts tests/readBoundaries.test.ts`.

## Find the right place to change

| If you’re changing…                      | Start here                                                                                                                                                                                                                                         | Check it with                                                                                                                                                                                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A menu, form or trigger                  | [Devvit manifest](devvit.json), [server](src/server/app.ts), [UI routes](src/server/uiRoutes.ts) and [request readers](src/server/requestBodies.ts)                                                                                                | [Route declarations](tests/devvitConfig.test.ts) and [thread routes](tests/threadRoutes.integration.test.ts)                                                                                                                                                       |
| What mods can do or read                 | [Permissions](src/access/domain/permissions.ts), the handler in [ui](src/ui/) and [field prompts](src/ui/shared/fieldPrompts.ts)                                                                                                                   | An unauthorised request, a stale form and a successful save                                                                                                                                                                                                        |
| Thread settings, Import or backups       | [Thread config](src/configuration/domain/threadConfig.ts), [schema](src/configuration/codecs/schema.ts), [change path](src/configuration/application/editing/changeThreadConfigs.ts) and [backup format](src/configuration/codecs/backupFormat.ts) | [Earlier releases](tests/earlierReleases.integration.test.ts), [conflicts](tests/threadConflicts.integration.test.ts) and a backup round trip                                                                                                                      |
| Publication, retries or endings          | [Refresh rules](src/rotation/domain/refreshRules.ts), [thread refresh](src/rotation/application/publication/threadRefresh.ts) and [lifecycle](src/rotation/application/management/lifecycle.ts)                                                    | [Handovers](tests/handovers.integration.test.ts), [endings](tests/lifecycle.endings.integration.test.ts) and [hourly checks](tests/refreshCheck.integration.test.ts)                                                                                               |
| Start, pause or delete                   | [Start review](src/moderation/application/reviewStart.ts), [list and deletion checks](src/moderation/application/lifecycle.ts) and [thread lifecycle](src/configuration/domain/lifecycle.ts)                                                       | [Monthly previews and starts](tests/monthly.integration.test.ts), [paused recovery](tests/pausedRecovery.integration.test.ts), [stale confirmations](tests/lifecycle.confirmations.integration.test.ts) and [endings](tests/lifecycle.endings.integration.test.ts) |
| Installation, upgrade or an hourly check | [Jobs](src/maintenance/application/jobs.ts), [hourly steps](src/maintenance/application/hourly.ts) and [bindings](src/composition/jobs.ts)                                                                                                         | [An interrupted check](src/maintenance/application/hourly.test.ts) and [upgrade routes](src/server/triggers.lifecycle.test.ts)                                                                                                                                     |
| Pins and displacement                    | [Highlights](src/highlights/index.ts) and [the pin form](src/ui/pins/pinForm.ts)                                                                                                                                                                   | [Highlights integration](tests/highlights.integration.test.ts) and a full set of six highlights on a test subreddit                                                                                                                                                |

[CONTEXT.md](CONTEXT.md) defines the terms. [INVARIANTS.md](INVARIANTS.md) pairs the behaviour we rely on with tests. [AGENTS.md](AGENTS.md) covers code conventions and where related changes belong.

Two jobs can hold different thread locks and still change the same ordered list. Use the [highlight session](src/highlights/application/highlightSession.ts) inside the thread lock when a pin can change. Keep the claim from the slot decision through placement. The [overlapping jobs test](tests/overlappingPins.integration.test.ts) starts another job in the gap after an unpin and checks both slots and the following day’s jobs.

Devvit can start a refresh while the scheduler still lists it as due in the future. Each new refresh carries its own `deliveryId`. Pass it back to the scheduler adapter when handling the job. The overlap test also delivers a job 10 milliseconds early, then delivers its retry twice and checks that only one post appears.

For a bug, reproduce it with a failing test before fixing it. Unit tests live beside the code. Integration tests in `tests/` use Devvit’s in-memory harness. The [highlight](tests/support/harnessHighlights.ts) and [moderation](tests/support/harnessModeration.ts) substitutes let tests check our decisions. Reddit still controls how actions and forms appear in the client.

## Check a risky change

Use the in-memory Devvit harness for fresh installation, reinstall and failure injection. Exercise a repeated request and a conflicting moderator change. Include Preview and a second save while the conflict form is being built. For publication, interrupt before sending, after Reddit accepts and after recording the ID. For dates, include a leap year, a short month and an early cap. For deletion, check retained history and logs as well as the displayed result.

### Rehearse nine thread configurations

Run `npm run test:rehearsal` to exercise the [importable YAML](tests/fixtures/rotation-rehearsal.yaml) in the in-memory Devvit harness. It reads the exact file and submits the review token through the confirmation route. A simulated clock advances from Saturday 27 February 2027 into Sunday 28 February. The daily, Sunday, 31st and last-Sunday rules all fire that day. The test checks the March dates, including the return to the 31st.

**Live use replaces every thread config and can publish seven posts.** Use only an empty disposable test subreddit with clear highlights. Keep production, existing rehearsals and active soaks untouched. Open **Sticky Manager threads → Import thread configs**. Select **The text pasted below**, paste the whole YAML file and press **Show what would change**. Check the summary for nine additions and no deletions before choosing **Replace all thread configs** and pressing **Continue**. A surviving backup means this is a recovery exercise. Stop there if you need to preserve it.

| Exercise                                                 | Expected result                                                                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Open Status after the first refreshes                    | Seven running, one paused and one ended. Daily, weekly and month-end request slots 1, 2 and 3. The ended entry gets one cleanup check and stays ended. |
| Add two ordinary comments to `test-cap`                  | One replacement and a locked predecessor with a stickied link to the new post.                                                                         |
| Add two to `test-month-end` before its calendar deadline | Early replacement with the same upcoming calendar date.                                                                                                |
| Add two to `test-sunset`                                 | Final note, locked post and no successor.                                                                                                              |
| Check `test-one-off` after one hour                      | Final note and no successor.                                                                                                                           |
| Check `test-paused` and `test-ended`                     | Neither publishes unless explicitly resumed or restarted.                                                                                              |

The harness also checks a conflicting monthly edit and the fourth automatic publication in 15 minutes. It advances the clock and verifies that the held post rotates once when the window clears.

The file uses fixed UTC times. A daily thread gets at least six hours before a scheduled rotation. A weekly post created on Sunday waits until the next Sunday. Use the harness for rapid repeats. Reimporting unchanged definitions leaves existing posts in place. Removing a definition alone can leave a live post pinned, so end the test threads before clearing them.

## When a test needs Reddit

Use a separate app and test subreddit you control. Check the app name and target first, including any `DEVVIT_SUBREDDIT` override. A playtest uploads code, can replace the installed build and can create real posts, locks, pins, wiki revisions and modmail. Coordinate before touching a shared test installation.

```sh
npx devvit playtest YOUR_TEST_SUBREDDIT
```

Exercise the changed path. For UI work, check desktop and mobile, including the long text, cancel path and a second moderator’s edit. For rotations, compare Status with New, the highlights, the old post and the note’s destination. A successful build or a scheduler acknowledgement doesn’t establish that Reddit ran the job.

## Send a change

Describe the moderator-visible difference, the checks you ran and anything still untested. Mention any new permission, stored field or upgrade step. Update prompts, in-app Help and the README together when a form changes. Keep internal notes, screenshots with real data and diagnostic logs out of the contribution.
