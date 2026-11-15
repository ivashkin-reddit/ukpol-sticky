import type { WikiPagePermissionLevel } from "@devvit/web/server";

// The wiki permission the app's pages take: only moderators may edit them.

// WORKAROUND: WikiPagePermissionLevel.MODS_ONLY is written as its numeric value
//   cause: @devvit/web/server 0.15.2 re-exports @devvit/reddit, whose index exports its models (where the
//          WikiPagePermissionLevel enum lives) with `export type *`, so the enum has no importable runtime value;
//          `WikiPagePermissionLevel.MODS_ONLY` would be undefined at runtime.
//   blocked: the enum value ships inside Devvit's published packages; this repo cannot export it.
//   fix: Devvit exports WikiPagePermissionLevel as a value; then pass WikiPagePermissionLevel.MODS_ONLY directly.
//   until: a value import of WikiPagePermissionLevel from "@devvit/web/server" compiles (today: TS1485, a type-only
//          declaration).
// The enum-member type annotation keeps tsc checking the literal against Devvit's definition.
// eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment -- see the WORKAROUND above
export const MODS_ONLY: WikiPagePermissionLevel.MODS_ONLY = 2;
