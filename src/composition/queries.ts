import type { getThreadConfigsStatus, ConfigurationPorts, readForManagement } from "../configuration/index.js";
import type {
    RotationPorts,
    getThreadStatuses,
    preview,
    findLivePostLink,
    readLivePost,
    threadsInProgress,
} from "../rotation/index.js";

export function managementReads(config: ConfigurationPorts): Parameters<typeof readForManagement>[0] {
    return { threadConfigStore: { read: config.threadConfigStore.read } };
}
export function configReads(config: ConfigurationPorts): Parameters<typeof getThreadConfigsStatus>[0] {
    return { ...managementReads(config), backupState: { read: config.backupState.read } };
}

type Snapshot = Parameters<typeof getThreadStatuses>[1];
export function statusReads(ports: RotationPorts): Snapshot {
    const { livePosts, refreshJobs, refreshCheckRuns, journal } = ports;
    return {
        now: ports.now,
        refreshJobs: { pending: refreshJobs.pending, hasHourlyCheck: refreshJobs.hasHourlyCheck },
        livePosts: {
            all: livePosts.all,
            handovers: livePosts.handovers,
            endings: livePosts.endings,
            getCommentCap: livePosts.getCommentCap,
            getOwnText: livePosts.getOwnText,
        },
        refreshStatus: { read: ports.refreshStatus.read },
        refreshCheckRuns: { list: refreshCheckRuns.list, lastCompleted: refreshCheckRuns.lastCompleted },
        appliedThreadConfigs: { matches: ports.appliedThreadConfigs.matches },
        highlights: { list: ports.highlights.list },
        journal: { read: journal.read, window: journal.window },
        posts: {
            get: async (key: string): ReturnType<Snapshot["posts"]["get"]> => {
                const { id, title, numberOfComments, createdAt } = await ports.posts.get(key);
                return { id, title, numberOfComments, createdAt };
            },
        },
    };
}
type Preview = Parameters<typeof preview>[1];
export function previewReads(ports: RotationPorts): Preview {
    return {
        now: ports.now,
        journal: { window: ports.journal.window },
        highlights: { list: ports.highlights.list },
        livePosts: { get: ports.livePosts.get, getOwnText: ports.livePosts.getOwnText },
        posts: {
            get: async (key: string): ReturnType<Preview["posts"]["get"]> => {
                const { id, createdAt, numberOfComments } = await ports.posts.get(key);
                return { id, createdAt, numberOfComments };
            },
        },
    };
}
type Link = Parameters<typeof findLivePostLink>[1];
export function linkReads(ports: RotationPorts): Link {
    return {
        livePosts: { get: ports.livePosts.get },
        posts: {
            get: async (key: string): ReturnType<Link["posts"]["get"]> => {
                const { id, permalink } = await ports.posts.get(key);
                return { id, permalink };
            },
        },
    };
}
type TextRead = Parameters<typeof readLivePost>[1];
export function textReads(ports: RotationPorts): TextRead {
    return {
        now: ports.now,
        livePosts: { get: ports.livePosts.get, getOwnText: ports.livePosts.getOwnText },
        posts: {
            get: async (key: string): ReturnType<TextRead["posts"]["get"]> => {
                const { id, title, body, numberOfComments } = await ports.posts.get(key);
                return { id, title, body, numberOfComments };
            },
        },
    };
}
export function recoveryReads(ports: RotationPorts): Parameters<typeof threadsInProgress>[0] {
    return {
        journal: { all: ports.journal.all },
        livePosts: { handovers: ports.livePosts.handovers, endings: ports.livePosts.endings },
    };
}
