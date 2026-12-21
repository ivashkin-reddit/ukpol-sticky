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

## Find the right place to change

| If you’re changing…                | Start here                                                                                                                                                              | Check it with                                                                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A menu, form or trigger            | [Devvit manifest](devvit.json), [server](src/server/app.ts), [UI routes](src/server/uiRoutes.ts) and [request readers](src/server/requestBodies.ts)                     | [Route declarations](tests/devvitConfig.test.ts) and [thread routes](tests/threadRoutes.integration.test.ts)                                                         |
| What mods can do or read           | [Permissions](src/moderators.ts), the handler in `src/` and [field prompts](src/fieldPrompts.ts)                                                                        | An unauthorised request, a stale form and a successful save                                                                                                          |
| Thread settings, Import or backups | [Thread config](src/configuration/domain/threadConfig.ts), [change path](src/configuration/changePath.ts) and [backup format](src/configuration/domain/backupFormat.ts) | [Earlier releases](tests/earlierReleases.integration.test.ts), [conflicts](tests/threadConflicts.integration.test.ts) and a backup round trip                        |
| Publication, retries or endings    | [Refresh rules](src/rotation/domain/refreshRules.ts), [thread refresh](src/rotation/threadRefresh.ts) and [lifecycle](src/rotation/lifecycle.ts)                        | [Handovers](tests/handovers.integration.test.ts), [endings](tests/lifecycle.endings.integration.test.ts) and [hourly checks](tests/refreshCheck.integration.test.ts) |
| Pins and displacement              | [Highlights](src/highlights/index.ts) and [the pin form](src/pinForm.ts)                                                                                                | [Highlights integration](tests/highlights.integration.test.ts) and a full set of six highlights on a test subreddit                                                  |

[CONTEXT.md](CONTEXT.md) defines the terms. [INVARIANTS.md](INVARIANTS.md) pairs the behaviour we rely on with tests. [AGENTS.md](AGENTS.md) covers code conventions and where related changes belong.

For a bug, reproduce it with a failing test before fixing it. Unit tests live beside the code. Integration tests in `tests/` use Devvit’s in-memory harness. The [highlight](tests/support/harnessHighlights.ts) and [moderation](tests/support/harnessModeration.ts) substitutes let tests check our decisions. Reddit still controls how actions and forms appear in the client.

## Check a risky change

Use the in-memory Devvit harness for fresh installation, reinstall and failure injection. Exercise a repeated request and a conflicting moderator change. For publication, interrupt before sending, after Reddit accepts and after recording the ID. For dates, include a leap year, a short month and an early cap. For deletion, check retained history and logs as well as the displayed result.

## When a test needs Reddit

Use a separate app and test subreddit you control. Check the app name and target first, including any `DEVVIT_SUBREDDIT` override. A playtest uploads code, can replace the installed build and can create real posts, locks, pins, wiki revisions and modmail. Coordinate before touching a shared test installation.

```sh
npx devvit playtest YOUR_TEST_SUBREDDIT
```

Exercise the changed path. For UI work, check desktop and mobile, including the long text, cancel path and a second moderator’s edit. For rotations, compare Status with New, the highlights, the old post and the note’s destination. A successful build or a scheduler acknowledgement doesn’t establish that Reddit ran the job.

## Send a change

Describe the moderator-visible difference, the checks you ran and anything still untested. Mention any new permission, stored field or upgrade step. Update prompts, in-app Help and the README together when a form changes. Keep internal notes, screenshots with real data and diagnostic logs out of the contribution.
