import { describe, expect, it } from "vitest";
import { createFakeDevvitContext, listingOf, userIdOf } from "../tests/support/fakeDevvitContext.js";
import { authoriseManager, canManagePosts, identifyCaller } from "./moderators.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(identifyCaller, (): void => {
    it.for<string | undefined>([undefined, ""])(
        "treats a request with no user ID (%j) as no moderator, without asking Reddit",
        TEST_OPTIONS,
        async (userId: string | undefined): Promise<void> => {
            expect.assertions(3);

            const { context, reddit } = createFakeDevvitContext("testsub", userId);

            await expect(identifyCaller(context)).resolves.toStrictEqual({ kind: "other", username: undefined });
            expect(reddit.getModerators).not.toHaveBeenCalled();
            expect(reddit.getCurrentUsername).not.toHaveBeenCalled();
        },
    );

    it("reads the request's subreddit's whole moderator listing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("mod_user"));
        reddit.getModerators.mockReturnValue(listingOf([{ username: "mod_user", permissions: ["all"] }]));
        await identifyCaller(context);

        expect(reddit.getModerators).toHaveBeenCalledExactlyOnceWith({ subredditName: "testsub" });
    });

    it(
        "identifies a moderator by the request's user ID, with their name and permissions from the listing",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("Mod_User"));
            reddit.getModerators.mockReturnValue(
                listingOf([
                    { username: "a_moderator", permissions: ["all"] },
                    { username: "Mod_User", permissions: ["posts", "wiki"] },
                ]),
            );

            await expect(identifyCaller(context)).resolves.toStrictEqual({
                kind: "moderator",
                moderator: { username: "Mod_User", permissions: ["posts", "wiki"] },
            });
            expect(reddit.getCurrentUsername).not.toHaveBeenCalled();
        },
    );

    it("counts a moderator with no permissions as a moderator", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("mod_user"));
        reddit.getModerators.mockReturnValue(listingOf([{ username: "mod_user", permissions: [] }]));

        await expect(identifyCaller(context)).resolves.toStrictEqual({
            kind: "moderator",
            moderator: { username: "mod_user", permissions: [] },
        });
    });

    it(
        "names a caller whose user ID no listing entry has, as Reddit names them, for the refusal",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("someone"));
            reddit.getCurrentUsername.mockResolvedValue("someone");
            reddit.getModerators.mockReturnValue(listingOf([{ username: "a_moderator", permissions: ["all"] }]));

            await expect(identifyCaller(context)).resolves.toStrictEqual({ kind: "other", username: "someone" });
        },
    );

    it(
        "does not take an entry with the caller's name but another user ID for theirs",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            const { context, reddit } = createFakeDevvitContext("testsub", "t2_someone_else");
            reddit.getCurrentUsername.mockResolvedValue("mod_user");
            reddit.getModerators.mockReturnValue(listingOf([{ username: "mod_user", permissions: ["all"] }]));

            await expect(identifyCaller(context)).resolves.toStrictEqual({ kind: "other", username: "mod_user" });
        },
    );

    it.for<string | undefined>([undefined, ""])(
        "leaves unnamed a caller who is no moderator and whom Reddit names %j",
        TEST_OPTIONS,
        async (username: string | undefined): Promise<void> => {
            expect.assertions(1);

            const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("someone"));
            reddit.getCurrentUsername.mockResolvedValue(username);

            await expect(identifyCaller(context)).resolves.toStrictEqual({ kind: "other", username: undefined });
        },
    );
});

describe(canManagePosts, (): void => {
    it.for<readonly string[]>([["all"], ["posts"], ["wiki", "posts"]])(
        "lets a moderator with %j change posts",
        TEST_OPTIONS,
        (permissions: readonly string[]): void => {
            expect.assertions(1);

            expect(canManagePosts({ username: "mod_user", permissions })).toBe(true);
        },
    );

    it.for<readonly string[]>([[], ["wiki"], ["mail", "flair"]])(
        "refuses a moderator with %j",
        TEST_OPTIONS,
        (permissions: readonly string[]): void => {
            expect.assertions(1);

            expect(canManagePosts({ username: "mod_user", permissions })).toBe(false);
        },
    );
});

describe(authoriseManager, (): void => {
    it("refuses a caller who does not moderate the subreddit, naming them", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("someone"));
        reddit.getCurrentUsername.mockResolvedValue("someone");

        await expect(authoriseManager(context)).resolves.toStrictEqual({ kind: "notModerator", username: "someone" });
    });

    it("refuses a moderator without the Everything or Posts permission", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("mod_user"));
        reddit.getModerators.mockReturnValue(listingOf([{ username: "mod_user", permissions: ["config"] }]));

        await expect(authoriseManager(context)).resolves.toStrictEqual({
            kind: "noPermission",
            moderator: { username: "mod_user", permissions: ["config"] },
        });
    });

    it.for<readonly string[]>([["posts"], ["all"]])(
        "allows a moderator with %j",
        TEST_OPTIONS,
        async (permissions: readonly string[]): Promise<void> => {
            expect.assertions(1);

            const { context, reddit } = createFakeDevvitContext("testsub", userIdOf("mod_user"));
            reddit.getModerators.mockReturnValue(listingOf([{ username: "mod_user", permissions }]));

            await expect(authoriseManager(context)).resolves.toStrictEqual({
                kind: "allowed",
                moderator: { username: "mod_user", permissions },
            });
        },
    );
});
