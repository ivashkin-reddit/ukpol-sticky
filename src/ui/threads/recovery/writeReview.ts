import type { UiResponse } from "@devvit/web/shared";
import type { WriteReview } from "../../../rotation/views.js";
import { choiceField, identityField } from "../../shared/selectFields.js";
import { THREAD_FORM_NAMES } from "../fields/threadFields.js";
import type { ThreadsFormEvent } from "../fields/threadFields.js";
import { confirmationValue, confirmationToken } from "../fields/threadTokens.js";
import type { WriteReviewContext } from "../forms/threadAccess.js";

const REFUSED = {
    showToast:
        "No result attached. Reopen Threads. Check the ID, community, app author, time and parent. A post may already belong to another thread.",
};
function review(name: string, op: WriteReview): UiResponse {
    const what = { post: "a new post", endNote: "an end note", finalNote: "a final note" }[op.kind];
    const parent = op.parent === undefined ? "" : ` The previous or parent post is ${op.parent}.`;
    return {
        showForm: {
            name: THREAD_FORM_NAMES.threads,
            form: {
                title: "Check Reddit before retrying",
                description: `Sticky Manager tried to create ${what} for ${name} at ${new Date(op.started).toISOString()}.${parent} Check the app account’s posts or comments first. If more than one result could match, cancel. Retrying can create a duplicate.`,
                fields: [
                    identityField("open", "Thread", { label: name, value: confirmationToken("resolve", op.attempt) }),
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
    context: WriteReviewContext,
    moderator: string,
): Promise<UiResponse> {
    const id = event.resultId?.trim();
    if (confirmationValue(event.open, "review") !== undefined) {
        const entry = (await context.pendingReviews()).find(
            (op: WriteReview): boolean => confirmationValue(event.open, "review") === op.attempt,
        );
        return entry === undefined ? REFUSED : review(entry.name, entry);
    }
    if (!(
        (event.decision === "attach" && id !== undefined && id !== "") ||
        (event.decision === "retry" && (id === undefined || id === ""))
    )) {
        return REFUSED;
    }
    const resolved = await context.reconcileWrite({
        token: confirmationValue(event.open, "resolve") ?? "",
        moderator,
        appSlug: context.appSlug,
        subredditId: context.subredditId,
        id: id === "" ? undefined : id,
    });
    return resolved === "resolved"
        ? { showToast: "Review saved. Check Sticky Manager status for the result." }
        : REFUSED;
}
