import type { ThreadConfig, ChangeRequest, ChangeOutcome, readForManagement } from "../configuration/index.js";
import type { Preview, LivePostView } from "../rotation/index.js";

export interface Management {
    readonly appSlug: string;
    readonly subredditId: string;
    readonly now: () => Date;
    readonly read: () => ReturnType<typeof readForManagement>;
    readonly preview: (config: ThreadConfig) => Promise<Preview>;
    readonly conflict: (
        name: string,
        current: ThreadConfig | undefined,
    ) => Promise<Extract<ChangeOutcome, { kind: "conflict" }>>;
    readonly save: (request: ChangeRequest) => Promise<ChangeOutcome>;
    readonly live: (name: string) => Promise<LivePostView | undefined>;
    readonly active: () => Promise<readonly string[]>;
}
