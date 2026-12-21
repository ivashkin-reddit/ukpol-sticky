import { createJobs } from "../maintenance/index.js";
import type { Jobs } from "../maintenance/index.js";
import { cleanDeleted, rotateIfCapReached } from "../rotation/index.js";
import type { NewComment } from "../rotation/index.js";
import type { RotationContext } from "./contexts.js";
import { rotationPorts, configurationPorts } from "./ports.js";

export function bindJobs(context: RotationContext): Jobs {
    const rotation = rotationPorts(context);
    return createJobs({ rotation, configuration: configurationPorts(context, rotation), now: (): Date => new Date() });
}

interface Events {
    readonly comment: (comment: NewComment) => Promise<void>;
    readonly deleted: (id: string) => Promise<void>;
}
export function bindEvents(context: RotationContext): Events {
    const rotation = rotationPorts(context);
    return {
        comment: async (comment: NewComment): Promise<void> => {
            await rotateIfCapReached(comment, rotation);
        },
        deleted: async (id: string): Promise<void> => {
            await cleanDeleted(id, rotation);
        },
    };
}
