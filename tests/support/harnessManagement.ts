import type { ScheduledJob } from "@devvit/web/server";
import { vi } from "vitest";
import type { Change } from "../../src/changes/index.js";
import { changesPorts, configurationPorts, rotationPorts } from "../../src/composition/ports.js";
import type { DevvitContext } from "../../src/composition/ports.js";
import { fingerprint } from "../../src/configuration/index.js";
import type { ThreadConfig } from "../../src/configuration/index.js";
import { settingsValuesOf, THREAD_FIELDS } from "../../src/ui/threads/fields/threadFields.js";
import { settingsFieldFingerprints } from "../../src/ui/threads/fields/threadMerge.js";
import { lifecycleToken, livePostToken, threadToken } from "../../src/ui/threads/fields/threadTokens.js";
import { listRefreshJobs, submitPostAt } from "./devvitHarness.js";
import { freezeDate } from "./fakeClock.js";
import { createHarnessWorld } from "./harnessWorld.js";
import type { HarnessWorld } from "./harnessWorld.js";
import { silenceConsole } from "./silenceConsole.js";
import { seedThreadConfigs } from "./storedThreadConfigs.js";

// Reading back what the threads forms change on Devvit's harness, through the real adapters, and the bodies the forms
// submit, built as Reddit's client would from the forms the app shows.

const COMMENT_CAP = 500;

/** A weekly thread pinned in slot 1, as the threads forms' harness tests manage it. */
export const MANAGED_REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread",
    frequency: "sundays",
    postTime: "16:00",
    slot: 1,
    sticky: true,
    maxComments: COMMENT_CAP,
    body: "Body",
};

/** A world at 10:00 whose thread configs are `configs`, with regular-mt's live post published at 09:00. */
export async function managedWorld(
    configs: readonly ThreadConfig[],
): Promise<Readonly<{ world: HarnessWorld; postId: string }>> {
    freezeDate("2026-11-15T10:00:00Z");
    silenceConsole("log");
    const world = createHarnessWorld(undefined);
    await seedThreadConfigs(configs);
    const postId = await submitPostAt("2026-11-15T09:00:00Z", "Weekly megathread", "Body");
    vi.setSystemTime(new Date("2026-11-15T10:00:00Z"));
    await rotationPorts(world.context).livePosts.set(MANAGED_REGULAR_MT.name, postId);
    return { world, postId };
}

/** The stored thread configs; none when none are stored, or they cannot be read. */
export async function readStoredThreadConfigs(context: DevvitContext): Promise<readonly ThreadConfig[]> {
    const { list } = await configurationPorts(context).threadConfigStore.read();
    return list.kind === "readable" ? list.configs : [];
}

/** The stored thread config named `configName`. */
export async function storedThread(context: DevvitContext, configName: string): Promise<ThreadConfig | undefined> {
    return (await readStoredThreadConfigs(context)).find((config: ThreadConfig): boolean => config.name === configName);
}

/** The change history's entries, oldest first, of the kind given. */
export async function readChanges(context: DevvitContext, kind: Change["kind"]): Promise<readonly Change[]> {
    return (await changesPorts(context).all()).filter((change: Change): boolean => change.kind === kind);
}

/** The refresh jobs pending for the thread config named `configName`. */
export async function refreshJobsFor(configName: string): Promise<readonly ScheduledJob[]> {
    return (await listRefreshJobs()).filter(
        (job: Readonly<{ data?: Readonly<Record<string, unknown>> | undefined }>): boolean =>
            job.data?.["configName"] === configName,
    );
}

/** A thread form's submission for `config` as stored, its token as the form carries it, with `changes` to its fields. */
export function threadFormBody(
    config: ThreadConfig,
    changes: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
    const values = settingsValuesOf(config);
    return {
        [THREAD_FIELDS.thread]: [threadToken(fingerprint(config), config.name, settingsFieldFingerprints(config))],
        [THREAD_FIELDS.title]: values.title,
        [THREAD_FIELDS.frequency]: [values.frequency],
        [THREAD_FIELDS.monthly]: values.monthly ?? "",
        [THREAD_FIELDS.postTime]: values.postTime,
        // Reddit's client submits a number field left empty as 0.
        [THREAD_FIELDS.maxComments]: values.maxComments ?? 0,
        [THREAD_FIELDS.ageLimit]: values.ageLimit ?? 0,
        [THREAD_FIELDS.pin]: [values.pin],
        [THREAD_FIELDS.lockOnRefresh]: values.lockOnRefresh,
        [THREAD_FIELDS.then]: ["save"],
        ...changes,
    };
}

/** An End now form's submission for `config` as stored, choosing `confirm`, with `finalNote`. */
export function endNowBody(
    config: ThreadConfig,
    postId: string | null,
    { confirm, finalNote = "" }: Readonly<{ confirm: string; finalNote?: string }>,
): Readonly<Record<string, unknown>> {
    return {
        [THREAD_FIELDS.thread]: [lifecycleToken(fingerprint(config), config.name, postId)],
        [THREAD_FIELDS.finalNote]: finalNote,
        [THREAD_FIELDS.confirm]: [confirm],
    };
}

/** A Rotate now form's submission for `config`'s live post `postId`, choosing `confirm`. */
export function rotateNowBody(
    config: ThreadConfig,
    postId: string,
    confirm: string,
): Readonly<Record<string, unknown>> {
    return {
        [THREAD_FIELDS.livePost]: [livePostToken(fingerprint(config), postId, config.name)],
        [THREAD_FIELDS.confirm]: [confirm],
    };
}

/** A delete form's submission for `config` as stored, choosing `confirm`. */
export function deleteBody(
    config: ThreadConfig,
    postId: string | null,
    confirm: string,
): Readonly<Record<string, unknown>> {
    return {
        [THREAD_FIELDS.thread]: [lifecycleToken(fingerprint(config), config.name, postId)],
        [THREAD_FIELDS.confirm]: [confirm],
    };
}
