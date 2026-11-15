import type { ScheduledJob } from "@devvit/web/server";
import type { Change } from "../../src/changes/index.js";
import { changesPorts, configurationPorts } from "../../src/composition.js";
import type { DevvitContext } from "../../src/composition.js";
import { fingerprint } from "../../src/configuration/index.js";
import type { ThreadConfig } from "../../src/configuration/index.js";
import { settingsValuesOf, THREAD_FIELDS } from "../../src/threadFields.js";
import { threadToken } from "../../src/threadTokens.js";
import { listRefreshJobs } from "./devvitHarness.js";

// Reading back what the threads forms change on Devvit's harness, through the real adapters, and the bodies the forms
// submit, built as Reddit's client would from the forms the app shows.

/** The stored thread configs; none when none are stored, or they cannot be read. */
export async function readStoredThreadConfigs(context: DevvitContext): Promise<readonly ThreadConfig[]> {
    const { list } = await configurationPorts(context).threadConfigStore.read();
    return list.kind === "readable" ? list.configs : [];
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
        [THREAD_FIELDS.thread]: [threadToken(fingerprint(config), config.name)],
        [THREAD_FIELDS.title]: values.title,
        [THREAD_FIELDS.frequency]: [values.frequency],
        [THREAD_FIELDS.postTime]: values.postTime,
        [THREAD_FIELDS.maxComments]: values.maxComments,
        [THREAD_FIELDS.pin]: [values.pin],
        [THREAD_FIELDS.lockOnRefresh]: values.lockOnRefresh,
        [THREAD_FIELDS.then]: ["save"],
        ...changes,
    };
}
