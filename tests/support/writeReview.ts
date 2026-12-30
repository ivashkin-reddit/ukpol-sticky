import { defaults, fieldNamed, shownForm } from "./formFields.js";
import type { HarnessWorld } from "./harnessWorld.js";

const MENU = { location: "subreddit", targetId: "t5_testsub" };
export const THREADS = "/internal/forms/threads";
export const SAVED = { showToast: "Review saved. Check Sticky Manager status for the result." };
export const REFUSED = {
    showToast:
        "No result attached. Reopen Threads. Check the ID, community, app author, time and parent. A post may already belong to another thread.",
};
type Session = Pick<HarnessWorld, "deliver">;
export async function status({ deliver }: Session): Promise<string> {
    return JSON.stringify((await deliver("/internal/menu/status", MENU)).body);
}

export async function review({ deliver }: Session, name: string): Promise<Readonly<Record<string, unknown>>> {
    const menu = await deliver("/internal/menu/threads", MENU);
    const options = fieldNamed(shownForm(menu.body)?.fields ?? [], "open")?.options;
    const action = options?.find(({ label }): boolean => label === `Check Reddit for ${name}`);
    if (action === undefined) {
        throw new Error("The thread menu did not offer to review the pending write");
    }
    const result = await deliver(THREADS, { open: [action.value] });
    const form = shownForm(result.body);
    if (form?.title !== "Check Reddit before retrying") {
        throw new Error("Expected the recovery form");
    }
    return defaults(form.fields);
}
