import { describe, expect, vi } from "vitest";
import { rotationPorts } from "../src/composition/ports.js";
import { readThreadConfigsText } from "../src/configuration/index.js";
import { TEST_APP_SLUG } from "./support/devvitHarness.js";
import { it as devvitIt } from "./support/devvitTest.js";
import { freezeDate } from "./support/fakeClock.js";
import { defaults, optionLabels, optionValues, shownForm } from "./support/formFields.js";
import type { FieldView } from "./support/formFields.js";
import { readHarnessHighlights } from "./support/harnessHighlights.js";
import { readStoredThreadConfigs } from "./support/harnessManagement.js";
import { readHarnessComments, readHarnessPostState } from "./support/harnessModeration.js";
import { createHarnessWorld, moderatorListing, WEB_USER_AGENT } from "./support/harnessWorld.js";
import type { Delivery, HarnessWorld } from "./support/harnessWorld.js";
import { silenceConsole } from "./support/silenceConsole.js";

// Follow the forms across requests. Carry the returned choices and identity fields, including the review
// token, through the same client layout. A test that builds its own tokens would miss a broken form.
const NAME = "review-chat";
const BACKUP = "stickymgr/backup";
const THREADS = "/internal/forms/threads";
const THREAD = "/internal/forms/thread";
const MENU = { location: "subreddit", targetId: "t5_testsub" };
const IOS = "Reddit;iOS;2026.46.0.676861";
const ANDROID = "Reddit;Android;2026.49.0.2649050";
type Send = HarnessWorld["deliver"];

function fields(answer: Delivery): readonly FieldView[] {
    const form = shownForm(answer.body);
    if (form === undefined) {
        throw new Error(`Expected form, got ${JSON.stringify(answer)}`);
    }
    return form.fields;
}

function choose(answer: Delivery, key: string, value: string): Readonly<Record<string, unknown>> {
    const offered = fields(answer);
    if (!optionValues(offered, key).includes(value)) {
        throw new Error(`Expected ${key} to offer ${value}, got ${JSON.stringify(optionValues(offered, key))}`);
    }
    return { ...defaults(offered), [key]: [value] };
}

async function action(send: Send, then: string): Promise<Delivery> {
    const picker = await send("/internal/menu/threads", MENU);
    const editor = await send(THREADS, choose(picker, "open", `thread:${NAME}`));
    return await send(THREAD, choose(editor, "then", then));
}

async function addDraft(send: Send): Promise<void> {
    const picker = await send("/internal/menu/threads", MENU);
    const draft = await send(THREADS, choose(picker, "open", "action:add"));
    await send("/internal/forms/add-thread", {
        ...choose(draft, "pin", "1"),
        name: NAME,
        title: "Community chat",
        body: "Tell us about your week.",
        frequency: ["daily"],
        postTime: "08:00",
        maxComments: 100,
        lockOnRefresh: true,
        endNote: "Continue in {{new post}}.",
        finalNote: "Thanks for joining.",
    });
}

async function liveId(context: HarnessWorld["context"]): Promise<string> {
    const id = await rotationPorts(context).livePosts.get(NAME);
    if (id === undefined) {
        throw new Error("Expected a recorded live post");
    }
    return id;
}

describe("reviewing a fresh installation through the returned forms", (): void => {
    devvitIt.for([WEB_USER_AGENT, IOS, ANDROID])(
        "checks access at confirmation and follows a paused draft through retirement on %s",
        { timeout: 5000 },
        async (client: string): Promise<void> => {
            expect.assertions(5);

            freezeDate("2026-11-15T10:00:00Z");
            silenceConsole("log");
            silenceConsole("warn");
            const world = createHarnessWorld(undefined);
            const { context } = world;
            const send: Send = async (path, body): Promise<Delivery> => await world.deliver(path, body, client);
            await send("/internal/triggers/app-install", { type: "AppInstall" });
            const moderators = vi.spyOn(context.reddit, "getModerators").mockReturnValue(moderatorListing(["posts"]));
            const help = await send("/internal/menu/help", MENU);
            await addDraft(send);
            await send("/internal/jobs/backup-page", { name: "WriteBackupPage" });
            const preview = await action(send, "save-resume");
            const review = defaults(fields(preview));

            expect({
                help: JSON.stringify(help.body).includes("Getting started"),
                start: shownForm(preview.body)?.acceptLabel,
                identity: JSON.stringify(preview.body).includes(`Posting as u/${TEST_APP_SLUG}`),
                backup: world.wiki.settings(BACKUP),
                draft: readThreadConfigsText(world.wiki.revisions(BACKUP).at(-1)?.content ?? ""),
            }).toStrictEqual({
                help: true,
                start: "Confirm and start",
                identity: true,
                backup: { permLevel: 2, listed: true },
                draft: { kind: "valid", configs: await readStoredThreadConfigs(context) },
            });

            moderators.mockReturnValue(moderatorListing(["wiki"]));
            const denied = await send(THREAD, review);

            expect({
                response: denied.body,
                enabled: (await readStoredThreadConfigs(context))[0]?.enabled,
                posts: world.submitPost.mock.calls.length,
            }).toStrictEqual({
                response: {
                    showToast:
                        "Managing threads with Sticky Manager needs the Everything or Posts moderator permission.",
                },
                enabled: false,
                posts: 0,
            });

            moderators.mockReturnValue(moderatorListing(["posts"]));
            await send(THREAD, review);
            await send("/internal/jobs/refresh", { name: "RefreshStickyPosts", data: { configName: NAME } });
            const first = await liveId(context);
            const status = await send("/internal/menu/status", MENU);

            expect({
                reported: JSON.stringify(status.body).includes(first),
                pins: await readHarnessHighlights(),
            }).toStrictEqual({ reported: true, pins: [{ postId: first, highlightLabel: "MEGATHREAD" }] });

            vi.setSystemTime(new Date("2026-11-15T10:01:00Z"));
            const rotate = choose(await action(send, "rotate-now"), "confirm", "rotate");
            await send("/internal/forms/rotate-now", rotate);
            await send("/internal/forms/rotate-now", rotate);
            const second = await liveId(context);
            const successor = await rotationPorts(context).posts.get(second);

            expect({
                replaced: first !== second,
                pins: await readHarnessHighlights(),
                locked: (await readHarnessPostState(first)).locked,
                notes: await readHarnessComments(first),
            }).toMatchObject({
                replaced: true,
                pins: [{ postId: second, highlightLabel: "MEGATHREAD" }],
                locked: true,
                notes: [
                    {
                        text: `Continue in [Community chat](${successor.permalink}).`,
                        sticky: true,
                        distinguished: true,
                    },
                ],
            });

            const end = choose(await action(send, "end-now"), "confirm", "end");
            await send("/internal/forms/end-now", end);
            const remove = await action(send, "delete");
            const deleted = await send("/internal/forms/delete-thread", choose(remove, "confirm", "delete"));
            await send("/internal/jobs/backup-page", { name: "WriteBackupPage" });

            expect({
                options: optionLabels(fields(remove), "confirm"),
                result: deleted.body,
                configs: await readStoredThreadConfigs(context),
                saved: readThreadConfigsText(world.wiki.revisions(BACKUP).at(-1)?.content ?? ""),
                posts: world.submitPost.mock.calls.length,
                pins: await readHarnessHighlights(),
                locked: (await readHarnessPostState(second)).locked,
                notes: await readHarnessComments(second),
            }).toMatchObject({
                options: ["Delete review-chat from Sticky Manager", "Keep review-chat"],
                result: { showToast: "Deleted review-chat from Sticky Manager." },
                configs: [],
                saved: { kind: "valid", configs: [] },
                posts: 2,
                pins: [],
                locked: true,
                notes: [{ text: "Thanks for joining.", sticky: true, distinguished: true }],
            });
        },
    );
});

describe("a rotation while a lifecycle confirmation is open", (): void => {
    devvitIt.for([
        ["end-now", "end-now", "end"],
        ["delete", "delete-thread", "end-then-delete"],
        ["delete", "delete-thread", "delete"],
    ] as const)(
        "keeps the successor and settings when a moderator confirms %s on the old post (%s, %s)",
        { timeout: 5000 },
        async ([open, route, choice]): Promise<void> => {
            expect.assertions(2);

            freezeDate("2026-11-15T10:00:00Z");
            silenceConsole("log");
            silenceConsole("warn");
            const world = createHarnessWorld(undefined);
            const { context, deliver: send } = world;
            await send("/internal/triggers/app-install", { type: "AppInstall" });
            await addDraft(send);
            await send(THREAD, defaults(fields(await action(send, "save-resume"))));
            await send("/internal/jobs/refresh", { name: "RefreshStickyPosts", data: { configName: NAME } });
            const first = await liveId(context);
            const oldChoice = choose(await action(send, open), "confirm", choice);
            const original = await readStoredThreadConfigs(context);
            await send("/internal/forms/rotate-now", choose(await action(send, "rotate-now"), "confirm", "rotate"));
            const next = await liveId(context);

            expect(next).not.toBe(first);

            const answer = await send(`/internal/forms/${route}`, oldChoice);

            expect({
                response: answer.body,
                settings: await readStoredThreadConfigs(context),
                id: await rotationPorts(context).livePosts.get(NAME),
                pins: await readHarnessHighlights(),
                locked: (await readHarnessPostState(next)).locked,
                notes: await readHarnessComments(next),
            }).toStrictEqual({
                response: {
                    showToast: "review-chat's live post changed. Nothing was saved. Reopen the thread to review it.",
                },
                settings: original,
                id: next,
                pins: [{ postId: next, highlightLabel: "MEGATHREAD" }],
                locked: false,
                notes: [],
            });
        },
    );
});
