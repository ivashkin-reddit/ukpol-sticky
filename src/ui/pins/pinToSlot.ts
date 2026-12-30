import type { UiResponse } from "@devvit/web/shared";
import type { Moderator } from "../../access/views.js";
import type { PostRef } from "../../changes/views.js";
import type { PinContext } from "../../composition/index.js";
import { failureKind } from "../../diagnostics/index.js";
import { isHighlightLabel, MAX_HIGHLIGHTS } from "../../highlights/views.js";
import type { HighlightLabel, PinOutcome } from "../../highlights/views.js";
import type { ManagingThread } from "../../rotation/views.js";
import { KEEP_PINNED, layOutPinForm, NO_LABEL, NOT_PINNED, PIN_FORM_NAME } from "./pinForm.js";
import type { PinChoices } from "./pinForm.js";
import {
    BUSY_TOAST,
    confirmNotice,
    describeOutcome,
    describePinLog,
    keptToast,
    notModeratorToast,
    notThisSubredditToast,
    PERMISSION_TOAST,
    UNCHANGED_TOAST,
} from "./pinText.js";

// "Pin to slot": a post menu item answers with the pin form, and the form's submission pins the post. Each handler
// identifies the caller and checks the Everything or Posts permission before it reads anything else, and reads the
// post from Reddit rather than trusting the request. Nothing from a request is echoed back. Each handler builds the
// highlights' ports once, so the request reads the subreddit, and each post, from Reddit once.

/** The post a post menu item was pressed on, when it is a post. */
export type PinMenuEvent = Readonly<{ postId: string | undefined }>;

/** A pin form submission's choices, each as submitted, not yet checked. */
export type PinFormEvent = Readonly<{
    postId: string | undefined;
    slot: string | undefined;
    label: string | undefined;
    confirmUnpin: string | undefined;
}>;
export type { PinContext };

type Authorisation =
    Readonly<{ kind: "allowed"; moderator: Moderator }> | Readonly<{ kind: "refused"; response: UiResponse }>;

/** Whether the caller may pin: a moderator with the Everything or Posts permission; otherwise the refusal. */
async function authorise(context: PinContext): Promise<Authorisation> {
    const check = await context.authoriseManager();
    switch (check.kind) {
        case "notModerator": {
            const who = check.username === undefined ? "a request with no user" : `u/${check.username}`;
            console.warn(`Refused Pin to slot to ${who}: not a moderator of r/${context.subredditName}.`);
            return { kind: "refused", response: { showToast: notModeratorToast(context.subredditName) } };
        }
        case "noPermission":
            console.warn(
                `Refused Pin to slot to u/${check.moderator.username}: needs the Everything or Posts permission.`,
            );
            return { kind: "refused", response: { showToast: PERMISSION_TOAST } };
        case "allowed":
            return check;
    }
}

/** The post, read from Reddit and checked to be this subreddit's; undefined otherwise. */
/** The pin form for the post; shown again to confirm, with the slot and label the moderator `chosen`. */
async function showForm(
    { post, managedBy }: AllowedPin,
    shown: Readonly<{ notice: string | undefined; chosen?: PinChoices }>,
    handling: PinContext,
): Promise<UiResponse> {
    const highlights = await handling.describeHighlights(post.id);
    const form = layOutPinForm({ post, highlights, managedBy, notice: shown.notice, chosen: shown.chosen });
    return { showForm: { name: PIN_FORM_NAME, form } };
}

/** The slot chosen: 1 to 6, undefined for "Not pinned"; "invalid" for anything else, a missing choice included. */
function parseSlot(value: string | undefined): number | "invalid" | undefined {
    if (value === NOT_PINNED) {
        return undefined;
    }

    const slot = Number(value);
    return Number.isInteger(slot) && slot >= 1 && slot <= MAX_HIGHLIGHTS && String(slot) === value ? slot : "invalid";
}

/** The label chosen, undefined for "None"; "invalid" for anything but the four, a missing choice included. */
function parseLabel(value: string | undefined): HighlightLabel | "invalid" | undefined {
    if (value === NO_LABEL) {
        return undefined;
    }

    return value !== undefined && isHighlightLabel(value) ? value : "invalid";
}

type AllowedPin = Readonly<{
    kind: "allowed";
    moderator: Moderator;
    post: PostRef;
    managedBy: ManagingThread | undefined;
}>;
type PinAccess = AllowedPin | Readonly<{ kind: "refused"; response: UiResponse }>;

/** The toast for what "Pin to slot" did, after its log line. The form answers a confirmation itself. */
function answer(outcome: Exclude<PinOutcome, Readonly<{ kind: "confirm" }>>, access: AllowedPin): UiResponse {
    const who = `u/${access.moderator.username}`;
    switch (outcome.kind) {
        case "changed":
            console.log(describePinLog(outcome.change));
            return { showToast: describeOutcome(outcome.change) };
        case "unchanged":
            console.log(`${who} chose what post ${access.post.id} already had, so Pin to slot changed nothing.`);
            return { showToast: UNCHANGED_TOAST };
        case "busy":
            console.log(`${who} could not pin post ${access.post.id}: its thread or the highlights are changing.`);
            return { showToast: BUSY_TOAST };
    }
}

/** Shows the pin form again, logging why. */
async function showAgain(
    access: AllowedPin,
    reason: Readonly<{ notice: string | undefined; why: string; chosen?: PinChoices }>,
    handling: PinContext,
): Promise<UiResponse> {
    console.log(
        `Showed the pin form for post ${access.post.id} to u/${access.moderator.username} again: ${reason.why}.`,
    );
    return await showForm(
        access,
        { notice: reason.notice, ...(reason.chosen === undefined ? {} : { chosen: reason.chosen }) },
        handling,
    );
}

/** The moderator allowed to pin, and the post read from Reddit as this subreddit's; otherwise the refusal. */
async function authorisePost(postId: string | undefined, handling: PinContext): Promise<PinAccess> {
    const authorisation = await authorise(handling);
    if (authorisation.kind === "refused") {
        return authorisation;
    }

    const post = await handling.readPinTarget(postId);
    if (post === undefined) {
        return { kind: "refused", response: { showToast: notThisSubredditToast(handling.subredditName) } };
    }
    try {
        return {
            kind: "allowed",
            moderator: authorisation.moderator,
            post,
            managedBy: await handling.findManagingThread(post.id),
        };
    } catch (error: unknown) {
        console.error(`Could not check which thread manages post ${post.id}.`, failureKind(error));
        return {
            kind: "refused",
            response: {
                showToast:
                    "Could not check which thread manages this post. Check Sticky Manager status before pinning.",
            },
        };
    }
}

/** Shows the pin form again, asking the moderator to confirm the post Reddit would unpin. */
async function askToConfirm(
    access: AllowedPin,
    pending: Readonly<{ wouldUnpin: PostRef; confirmed: string | undefined; chosen: PinChoices }>,
    handling: PinContext,
): Promise<UiResponse> {
    const confirmed = pending.confirmed === undefined ? "nothing was confirmed" : "another post was confirmed";
    const why = `pinning it would unpin ${pending.wouldUnpin.id}, and ${confirmed}`;
    return await showAgain(
        access,
        { notice: confirmNotice(pending.wouldUnpin), why, chosen: pending.chosen },
        handling,
    );
}

/** The moderator chose to keep the highlights as they are: nothing is pinned, and the toast names what stays. */
async function keepPinned(access: AllowedPin, handling: PinContext): Promise<UiResponse> {
    const view = await handling.describeHighlights(access.post.id);
    console.log(
        `u/${access.moderator.username} chose to keep the highlights as they are, so post ${access.post.id} was not pinned.`,
    );
    return { showToast: keptToast(view.wouldUnpin) };
}

/** The slot and label chosen; undefined when either is one the form never offers. */
function readChoices(
    event: PinFormEvent,
): Readonly<{ slot: number | undefined; label: HighlightLabel | undefined }> | undefined {
    const slot = parseSlot(event.slot);
    const label = parseLabel(event.label);
    return slot === "invalid" || label === "invalid" ? undefined : { slot, label };
}

/** The post menu item: the pin form for the post, for a moderator who may change posts. */
export async function onPinMenu(event: PinMenuEvent, context: PinContext): Promise<UiResponse> {
    const handling = context;
    const access = await authorisePost(event.postId, handling);
    return access.kind === "refused" ? access.response : await showForm(access, { notice: undefined }, handling);
}

/** What the allowed moderator chose, carried out; the form again when a choice is one it never offers or unconfirmed. */
async function carryOut(event: PinFormEvent, access: AllowedPin, handling: PinContext): Promise<UiResponse> {
    const choices = readChoices(event);
    if (choices === undefined) {
        return await showAgain(
            access,
            { notice: undefined, why: "its slot or label is not one the form offers" },
            handling,
        );
    }

    if (event.confirmUnpin === KEEP_PINNED) {
        return await keepPinned(access, handling);
    }

    const outcome = await handling.pinToSlot({
        moderator: access.moderator.username,
        post: access.post,
        ...choices,
        confirmedUnpin: event.confirmUnpin,
    });
    return outcome.kind === "confirm"
        ? await askToConfirm(
              access,
              { wouldUnpin: outcome.wouldUnpin, confirmed: event.confirmUnpin, chosen: choices },
              handling,
          )
        : answer(outcome, access);
}

/**
 * The pin form's submission: pins, moves, relabels or unpins the post. A choice the form never offers shows the form
 * again; a full list the moderator has not confirmed shows it again with the post Reddit would unpin.
 */
export async function onPinForm(event: PinFormEvent, context: PinContext): Promise<UiResponse> {
    const handling = context;
    const access = await authorisePost(event.postId, handling);
    return access.kind === "refused" ? access.response : await carryOut(event, access, handling);
}
