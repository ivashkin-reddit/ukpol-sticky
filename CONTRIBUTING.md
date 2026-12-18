# Contributing to Sticky Manager

Sticky Manager is a TypeScript [Devvit Web](https://developers.reddit.com/docs/capabilities/devvit-web/devvit_web_overview) app: a small Node server, served with Hono and bundled with Vite, that Devvit calls for each trigger, scheduled task, menu item and form. It is based on [fsvreddit/ukpol-sticky](https://github.com/fsvreddit/ukpol-sticky).

```sh
npm ci
npm audit --audit-level=high
npm run typecheck
npm test                   # unit tests
npm run test:integration   # on Devvit's in-memory test harness
npm run lint
npm run format:check
npm run build              # the server bundle Devvit runs
npm run check:bundle
```

CI runs the same checks on every push. To try a change on Reddit, playtest it on a test subreddit you moderate: `npx devvit playtest <subreddit>`.

- [AGENTS.md](AGENTS.md) describes the architecture and the project's conventions.
- [CONTEXT.md](CONTEXT.md) defines the terms used in the code, logs and modmail.
