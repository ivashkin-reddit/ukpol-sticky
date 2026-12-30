import { authoriseManager } from "../access/index.js";
import type { Caller } from "../access/index.js";
import { lastChangeOf, readLatestChanges } from "../changes/index.js";
import {
    changeThreadConfigs,
    readForManagement,
    getThreadConfigsStatus,
    inspectRecovery,
    listBackupRevisions,
    reviewImport,
    confirmImport,
} from "../configuration/index.js";
import { describeHighlights, pinToSlot, readPinTarget } from "../highlights/index.js";
import { editText, deleteThread, pauseRunning, saveOrReview } from "../moderation/index.js";
import type { Management } from "../moderation/index.js";
import {
    findLivePostLink,
    getThreadStatuses,
    readLivePost,
    heldUntil,
    setOwnText,
    rotateThreadNow,
    endThreadNow,
    endThenDelete,
    pendingReviews,
    reconcileWrite,
    findManagingThread,
    preview,
    threadsInProgress,
} from "../rotation/index.js";
import type { DevvitContext, ModeratorsContext, HighlightsContext } from "./contexts.js";
import {
    accessPorts,
    configurationPorts,
    rotationPorts,
    highlightsPorts,
    managedLookup,
    changesPorts,
} from "./ports.js";
import {
    managementReads,
    configReads,
    previewReads,
    linkReads,
    statusReads,
    textReads,
    recoveryReads,
} from "./queries.js";
// Bind the last argument once per request. Only the remaining inputs are visible to the menu.
type Operation<F> = F extends (...args: infer A) => infer R
    ? A extends [...infer Inputs, unknown]
        ? (...args: Inputs) => R
        : never
    : never;
function bind<Inputs extends readonly unknown[], Ports, Result>(
    operation: (...args: readonly [...Inputs, Ports]) => Promise<Result>,
    ports: Readonly<Ports>,
): (...args: Inputs) => Promise<Result> {
    return async (...args: Inputs): Promise<Result> => await operation(...args, ports);
}
export interface HelpContext {
    readonly subredditName: string;

    readonly identifyCaller: () => Promise<Caller>;
}
export function bindHelp(context: ModeratorsContext): HelpContext {
    const access = accessPorts(context);

    return {
        subredditName: context.subredditName,

        identifyCaller: access.identifyCaller,
    };
}
export interface StatusContext {
    readonly subredditName: string;

    readonly identifyCaller: () => Promise<Caller>;
    readonly readLatestChanges: Operation<typeof readLatestChanges>;
    readonly getThreadConfigsStatus: Operation<typeof getThreadConfigsStatus>;
    readonly getThreadStatuses: Operation<typeof getThreadStatuses>;
    readonly findLivePostLink: Operation<typeof findLivePostLink>;
}
export function bindStatus(context: DevvitContext): StatusContext {
    const access = accessPorts(context);

    const rotation = rotationPorts(context);
    const configuration = configurationPorts(context, rotation);

    return {
        subredditName: context.subredditName,

        identifyCaller: access.identifyCaller,
        readLatestChanges: bind(readLatestChanges, { all: changesPorts(context).all }),
        getThreadConfigsStatus: bind(getThreadConfigsStatus, configReads(configuration)),
        getThreadStatuses: bind(getThreadStatuses, statusReads(rotation)),
        findLivePostLink: bind(findLivePostLink, linkReads(rotation)),
    };
}
export interface PinContext {
    readonly subredditName: string;

    readonly authoriseManager: Operation<typeof authoriseManager>;
    readonly describeHighlights: Operation<typeof describeHighlights>;
    readonly pinToSlot: Operation<typeof pinToSlot>;
    readonly readPinTarget: Operation<typeof readPinTarget>;
    readonly findManagingThread: Operation<typeof findManagingThread>;
}
export function bindPin(context: HighlightsContext & ModeratorsContext): PinContext {
    const access = accessPorts(context);
    const highlights = highlightsPorts(context);
    const managed = managedLookup(context);

    return {
        subredditName: context.subredditName,

        authoriseManager: bind(authoriseManager, access),
        describeHighlights: bind(describeHighlights, {
            readPost: highlights.highlights.readPost,
            list: highlights.highlights.list,
        }),
        pinToSlot: bind(pinToSlot, highlights),
        readPinTarget: bind(readPinTarget, { highlights: { readPost: highlights.highlights.readPost } }),
        findManagingThread: bind(findManagingThread, managed),
    };
}
export interface ThreadsContext {
    readonly subredditName: string;
    readonly appSlug: string;
    readonly subredditId: string;
    readonly authoriseManager: Operation<typeof authoriseManager>;
    readonly readForManagement: Operation<typeof readForManagement>;
    readonly editText: Operation<typeof editText>;
    readonly inspectRecovery: Operation<typeof inspectRecovery>;
    readonly listBackupRevisions: Operation<typeof listBackupRevisions>;
    readonly reviewImport: Operation<typeof reviewImport>;
    readonly confirmImport: Operation<typeof confirmImport>;
    readonly readLivePost: Operation<typeof readLivePost>;
    readonly heldUntil: Operation<typeof heldUntil>;
    readonly setOwnText: Operation<typeof setOwnText>;
    readonly rotateThreadNow: Operation<typeof rotateThreadNow>;
    readonly endThreadNow: Operation<typeof endThreadNow>;
    readonly endThenDelete: Operation<typeof endThenDelete>;
    readonly pendingReviews: Operation<typeof pendingReviews>;
    readonly reconcileWrite: Operation<typeof reconcileWrite>;
    readonly deleteThread: Operation<typeof deleteThread>;
    readonly pauseRunning: Operation<typeof pauseRunning>;
    readonly saveOrReview: Operation<typeof saveOrReview>;
}
function bindImports(
    configuration: ReturnType<typeof configurationPorts>,
): Pick<ThreadsContext, "inspectRecovery" | "listBackupRevisions" | "reviewImport" | "confirmImport"> {
    return {
        inspectRecovery: bind(inspectRecovery, {
            ...managementReads(configuration),
            backupPage: { read: configuration.backupPage.read },
        }),
        listBackupRevisions: bind(listBackupRevisions, {
            backupPage: { revisions: configuration.backupPage.revisions },
        }),
        reviewImport: bind(reviewImport, {
            ...managementReads(configuration),
            now: configuration.now,
            backupPage: { revisions: configuration.backupPage.revisions, read: configuration.backupPage.read },
        }),
        confirmImport: bind(confirmImport, configuration),
    };
}
export function bindThreads(context: DevvitContext): ThreadsContext {
    const access = accessPorts(context);

    const rotation = rotationPorts(context);
    const configuration = configurationPorts(context, rotation);
    const moderation: Management = {
        appSlug: context.appSlug,
        subredditId: context.subredditId,
        now: configuration.now,
        read: bind(readForManagement, managementReads(configuration)),
        save: bind(changeThreadConfigs, configuration),
        conflict: async (name, current): ReturnType<Management["conflict"]> => ({
            kind: "conflict",
            current,
            lastChange: lastChangeOf(name, await configuration.changeHistory.all(), configuration.now()),
        }),
        preview: bind(preview, previewReads(rotation)),
        live: bind(readLivePost, textReads(rotation)),
        active: bind(threadsInProgress, recoveryReads(rotation)),
    };
    return {
        subredditName: context.subredditName,
        appSlug: context.appSlug,
        subredditId: context.subredditId,
        authoriseManager: bind(authoriseManager, access),
        readForManagement: moderation.read,
        editText: bind(editText, { save: moderation.save }),
        ...bindImports(configuration),
        readLivePost: moderation.live,
        heldUntil: bind(heldUntil, { journal: { window: rotation.journal.window }, now: rotation.now }),
        setOwnText: bind(setOwnText, rotation),
        rotateThreadNow: bind(rotateThreadNow, rotation),
        endThreadNow: bind(endThreadNow, rotation),
        endThenDelete: bind(endThenDelete, rotation),
        pendingReviews: bind(pendingReviews, { journal: { all: rotation.journal.all } }),
        reconcileWrite: bind(reconcileWrite, rotation),
        deleteThread: bind(deleteThread, moderation),
        pauseRunning: bind(pauseRunning, moderation),
        saveOrReview: bind(saveOrReview, moderation),
    };
}
