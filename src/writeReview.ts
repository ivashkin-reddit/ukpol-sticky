import type { UiResponse } from "@devvit/web/shared";
import { rotationPorts } from "./composition.js";
import { reconcileWrite } from "./rotation/index.js";
import type { PendingWrite } from "./rotation/index.js";
import type { ThreadsContext } from "./threadAccess.js";
import { choiceField, identityField } from "./threadFieldLayouts.js";
import { THREAD_FORM_NAMES } from "./threadFields.js";
import type { ThreadsFormEvent } from "./threads.js";

const REFUSED = {
    showToast:
        "No result attached. Reopen Threads and check the pending write, subreddit, app author, time, parent and ID.",
};
function review(name: string, op: PendingWrite): UiResponse {
    const what = { post: "a new post", endNote: "an end note", finalNote: "a final note" }[op.kind];
    const parent = op.parent === undefined ? "" : ` The previous or parent post is ${op.parent}.`;
    return {
        showForm: {
            name: THREAD_FORM_NAMES.threads,
            form: {
                title: "Check Reddit before retrying",
                description: `Sticky Manager tried to create ${what} for ${name} at ${new Date(op.started).toISOString()}.${parent} Check the app account’s posts or comments first. If more than one result could match, cancel. Retrying can create a duplicate.`,
                fields: [
                    identityField("open", "Thread", { label: name, value: `resolve:${op.attempt}` }),
                    {
                        type: "string",
                        name: "resultId",
                        label: op.kind === "post" ? "Post ID (t3_…)" : "Comment ID (t1_…)",
                        required: false,
                    },
                    choiceField(
                        {
                            name: "decision",
                            label: "After checking Reddit",
                            options: [
                                { label: "I verified the result. Attach this ID.", value: "attach" },
                                {
                                    label: "I checked and nothing was created. Allow one retry if still due.",
                                    value: "retry",
                                },
                            ],
                            chosen: undefined,
                        },
                        {},
                    ),
                ],
                acceptLabel: "Confirm",
                cancelLabel: "Cancel",
            },
        },
    };
}
export async function reviewWrite(
    event: ThreadsFormEvent,
    context: ThreadsContext,
    moderator: string,
): Promise<UiResponse> {
    const ports = rotationPorts(context);
    const id = event.resultId?.trim();
    if (event.open?.startsWith("review:") === true) {
        const entry = Object.entries(await ports.journal.all()).find(
            ([, op]: readonly [string, PendingWrite]): boolean =>
                event.open === `review:${op.attempt}` && op.result === undefined,
        );
        return entry === undefined ? REFUSED : review(entry[0], entry[1]);
    }
    if (!(
        (event.decision === "attach" && id !== undefined && id !== "") ||
        (event.decision === "retry" && (id === undefined || id === ""))
    )) {
        return REFUSED;
    }
    const resolved = await reconcileWrite(
        {
            token: event.open?.slice("resolve:".length) ?? "",
            moderator,
            appSlug: context.appSlug,
            subredditId: context.subredditId,
            id: id === "" ? undefined : id,
        },
        ports,
    );
    return resolved === "resolved"
        ? { showToast: "Review saved. Check Sticky Manager status for the result." }
        : REFUSED;
}
