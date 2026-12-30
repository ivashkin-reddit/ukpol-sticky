import { describe, expect, it, vi } from "vitest";
import { THREAD_ENTRY } from "../../../../tests/support/changeFixtures.js";
import { freezeTime } from "../../../../tests/support/fakeClock.js";
import { createFakePost } from "../../../../tests/support/fakePosts.js";
import type { FakePost } from "../../../../tests/support/fakePosts.js";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { fingerprint } from "../../../configuration/index.js";
import { readLivePost, setOwnText } from "./ownText.js";
import type { OwnTextRequest } from "./ownText.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const NOW = "2026-11-15T10:02:00Z";
const LIVE_TEXT = "The live post's text.";

const REQUEST: OwnTextRequest = {
    configName: DAILY_CONFIG.name,
    postId: "t3_live",
    expectedFingerprint: fingerprint(LIVE_TEXT),
    text: "A text for this post only.",
    moderator: "mod_user",
};

/** Fakes over the daily thread config, whose live post t3_live shows LIVE_TEXT. */
function fakesWithLivePost(): Readonly<{ fakes: FakeRotationPorts; post: FakePost }> {
    const post = createFakePost({
        id: "t3_live",
        createdAt: new Date("2026-11-15T05:00:00Z"),
        numberOfComments: 3,
        body: LIVE_TEXT,
        title: "Daily thread",
    });
    const fakes = createFakeRotationPorts([DAILY_CONFIG], {
        get: async (): Promise<string | undefined> => await Promise.resolve("t3_live"),
    });
    fakes.posts.get.mockResolvedValue(post.post);
    return { fakes, post };
}

describe(setOwnText, (): void => {
    it(
        "records the own text before editing the post, then records the change and releases the lock",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(5);

            freezeTime(NOW);
            silenceConsole("log");
            const { fakes, post } = fakesWithLivePost();

            const outcome = await setOwnText(REQUEST, fakes.ports);

            expect(fakes.livePosts.setOwnText).toHaveBeenCalledBefore(post.edit);
            expect(post.edit).toHaveBeenCalledExactlyOnceWith({ text: REQUEST.text });
            await expect(fakes.livePosts.getOwnText("t3_live")).resolves.toStrictEqual({
                configName: DAILY_CONFIG.name,
                moderator: "mod_user",
                at: new Date(NOW),
            });
            expect(outcome).toStrictEqual({
                kind: "set",
                entry: {
                    kind: "ownText",
                    at: new Date(NOW),
                    moderator: "mod_user",
                    configName: DAILY_CONFIG.name,
                    post: { id: "t3_live", title: "Daily thread" },
                    lengthBefore: LIVE_TEXT.length,
                    lengthAfter: REQUEST.text.length,
                },
            });
            expect(fakes.threadLocks.unlock).toHaveBeenCalledExactlyOnceWith(DAILY_CONFIG.name);
        },
    );

    it(
        "reads the post once, adds the change to the change history and logs it",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const { fakes } = fakesWithLivePost();

            const outcome = await setOwnText(REQUEST, fakes.ports);

            expect(fakes.posts.get).toHaveBeenCalledExactlyOnceWith("t3_live");
            expect(fakes.changeHistory.add).toHaveBeenCalledExactlyOnceWith(
                outcome.kind === "set" ? outcome.entry : undefined,
            );
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "u/mod_user set the text of live post t3_live of thread config daily-thread (26 characters); refreshes keep it until it rotates.",
            );
        },
    );

    it(
        "drops the record, and records no change, when Reddit refuses the edit",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(4);

            const errorSpy = silenceConsole("error");
            const { fakes, post } = fakesWithLivePost();
            const refused = new Error("Reddit refused");
            post.edit.mockRejectedValue(refused);

            await expect(setOwnText(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "failed" });
            await expect(fakes.livePosts.getOwnText("t3_live")).resolves.toBeUndefined();
            expect(fakes.changeHistory.add).not.toHaveBeenCalled();
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                "Reddit refused u/mod_user's text for live post t3_live of thread config daily-thread:",
                "unexpected failure",
            );
        },
    );

    it("keeps the previous own text when Reddit refuses its replacement", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(4);

        freezeTime(NOW);
        silenceConsole("error");
        const { fakes, post } = fakesWithLivePost();
        const previous = { configName: DAILY_CONFIG.name, moderator: "earlier_mod", at: new Date(NOW) };
        await fakes.livePosts.setOwnText("t3_live", previous);
        post.edit.mockRejectedValue(new Error("Reddit refused"));

        await expect(setOwnText(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "failed" });
        await expect(fakes.livePosts.getOwnText("t3_live")).resolves.toStrictEqual(previous);
        expect(fakes.changeHistory.add).not.toHaveBeenCalled();
        expect(fakes.threadLocks.unlock).toHaveBeenCalledExactlyOnceWith(DAILY_CONFIG.name);
    });

    it(
        "restores edit protection without an expired name after a refused replacement",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeTime("2026-12-15T10:02:00Z");
            silenceConsole("error");
            const { fakes, post } = fakesWithLivePost();
            const previous = { configName: DAILY_CONFIG.name, moderator: "earlier_mod", at: new Date(NOW) };
            await fakes.livePosts.setOwnText("t3_live", previous);
            post.edit.mockImplementation(async (): Promise<never> => {
                vi.setSystemTime(new Date("2026-12-15T10:02:00.001Z"));
                return await Promise.reject(new Error("Reddit refused"));
            });

            await expect(setOwnText(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "failed" });
            await expect(fakes.livePosts.getOwnText("t3_live")).resolves.toStrictEqual({ ...previous, moderator: "" });
        },
    );

    it("refuses, writing nothing, while a refresh holds the thread's lock", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { fakes, post } = fakesWithLivePost();
        fakes.threadLocks.tryLock.mockResolvedValue(false);

        await expect(setOwnText(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "busy" });
        expect(post.edit).not.toHaveBeenCalled();
        expect(fakes.threadLocks.unlock).not.toHaveBeenCalled();
    });

    it("reports a rotation since the form opened, with the live post now", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const { fakes, post } = fakesWithLivePost();

        const outcome = await setOwnText({ ...REQUEST, postId: "t3_retired" }, fakes.ports);

        expect(outcome).toStrictEqual({
            kind: "rotated",
            livePost: {
                postId: "t3_live",
                title: "Daily thread",
                body: LIVE_TEXT,
                numberOfComments: 3,
                ownText: undefined,
            },
        });
        expect(post.edit).not.toHaveBeenCalled();
        expect(fakes.threadLocks.unlock).toHaveBeenCalledExactlyOnceWith(DAILY_CONFIG.name);
    });

    it("reports a thread with no live post now as rotated", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const fakes = createFakeRotationPorts([DAILY_CONFIG]);

        await expect(setOwnText(REQUEST, fakes.ports)).resolves.toStrictEqual({ kind: "rotated", livePost: undefined });
    });

    it(
        "reports text changed since the form opened, with the thread's last change",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            freezeTime(NOW);
            const { fakes, post } = fakesWithLivePost();
            const lastChange = { ...THREAD_ENTRY, configName: DAILY_CONFIG.name };
            await fakes.changeHistory.add(lastChange);

            const outcome = await setOwnText({ ...REQUEST, expectedFingerprint: fingerprint("older") }, fakes.ports);

            expect(outcome).toStrictEqual({
                kind: "changed",
                livePost: {
                    postId: "t3_live",
                    title: "Daily thread",
                    body: LIVE_TEXT,
                    numberOfComments: 3,
                    ownText: undefined,
                },
                lastChange,
            });
            expect(post.edit).not.toHaveBeenCalled();
        },
    );

    it("changes nothing when the text is the post's text already", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const { fakes, post } = fakesWithLivePost();

        await expect(setOwnText({ ...REQUEST, text: LIVE_TEXT }, fakes.ports)).resolves.toStrictEqual({
            kind: "unchanged",
        });
        expect(post.edit).not.toHaveBeenCalled();
    });

    it(
        "changes nothing when the post shows the text already, as after the same form delivered twice",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { fakes, post } = fakesWithLivePost();
            const delivered = { ...REQUEST, expectedFingerprint: fingerprint("the text before"), text: LIVE_TEXT };

            await expect(setOwnText(delivered, fakes.ports)).resolves.toStrictEqual({ kind: "unchanged" });
            expect(post.edit).not.toHaveBeenCalled();
        },
    );
});

describe(readLivePost, (): void => {
    it("reads the live post from Reddit, with its own text", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        freezeTime(NOW);
        const { fakes } = fakesWithLivePost();
        const ownText = { configName: DAILY_CONFIG.name, moderator: "mod_user", at: new Date(NOW) };
        await fakes.livePosts.setOwnText("t3_live", ownText);

        await expect(readLivePost("daily-thread", fakes.ports)).resolves.toStrictEqual({
            postId: "t3_live",
            title: "Daily thread",
            body: LIVE_TEXT,
            numberOfComments: 3,
            ownText,
        });
    });

    it("is undefined for a thread with no live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = createFakeRotationPorts([DAILY_CONFIG]);

        await expect(readLivePost("daily-thread", fakes.ports)).resolves.toBeUndefined();
        expect(fakes.posts.get).not.toHaveBeenCalled();
    });
});
