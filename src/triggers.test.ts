import { describe, expect, it, vi } from "vitest";
import { createFakeDevvitContext } from "../tests/support/fakeDevvitContext.js";
import type { FakeDevvitContext } from "../tests/support/fakeDevvitContext.js";
import { createFakeRotationPorts } from "../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../tests/support/silenceConsole.js";
import { rotationPorts } from "./composition.js";
import type * as Composition from "./composition.js";
import { forgetDeletedPost, rotateIfCapReached } from "./rotation/index.js";
import type { releaseDeletedPost } from "./rotation/index.js";
import type * as Rotation from "./rotation/index.js";
import { onCommentCreate, onPostDelete } from "./triggers.js";
import type { CommentCreateEvent, PostDeleteEvent } from "./triggers.js";

vi.mock(import("./composition.js"), (): Partial<typeof Composition> => ({
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

vi.mock(import("./rotation/index.js"), (): Partial<typeof Rotation> => ({
    releaseDeletedPost: vi.fn<typeof releaseDeletedPost>(),
    forgetDeletedPost: vi.fn<typeof forgetDeletedPost>(),
    rotateIfCapReached: vi.fn<typeof rotateIfCapReached>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

interface Wiring {
    readonly devvit: FakeDevvitContext;
    readonly rotation: FakeRotationPorts;
}

/** A Devvit context, with the composition root building fake ports from it. */
function wired(): Wiring {
    const devvit = createFakeDevvitContext();
    const rotation = createFakeRotationPorts();
    vi.mocked(rotationPorts).mockReturnValue(rotation.ports);
    return { devvit, rotation };
}

describe(onCommentCreate, (): void => {
    it.for<CommentCreateEvent>([{}, { post: { id: "" } }])(
        "logs and stops when the event has no post id (%j)",
        TEST_OPTIONS,
        async (event: CommentCreateEvent): Promise<void> => {
            expect.assertions(2);

            const warnSpy = silenceConsole("warn");
            await onCommentCreate(event, wired().devvit.context);

            expect(warnSpy).toHaveBeenCalledExactlyOnceWith("Ignoring a CommentCreate event without a post ID.");
            expect(vi.mocked(rotateIfCapReached)).not.toHaveBeenCalled();
        },
    );

    it("ignores the app's own comments", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { devvit } = wired();
        await onCommentCreate({ author: { name: devvit.context.appSlug }, post: { id: "t3_alpha" } }, devvit.context);

        expect(vi.mocked(rotateIfCapReached)).not.toHaveBeenCalled();
    });

    it("checks the commented post against its comment cap", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { devvit, rotation } = wired();
        await onCommentCreate({ author: { name: "someone" }, post: { id: "t3_alpha" } }, devvit.context);

        expect(vi.mocked(rotateIfCapReached)).toHaveBeenCalledExactlyOnceWith(
            { postId: "t3_alpha", reportedComments: 0 },
            rotation.ports,
        );
    });

    it("passes on the comment count the event reports for the post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { devvit, rotation } = wired();
        await onCommentCreate(
            { author: { name: "someone" }, post: { id: "t3_alpha", numComments: 42 } },
            devvit.context,
        );

        expect(vi.mocked(rotateIfCapReached)).toHaveBeenCalledExactlyOnceWith(
            { postId: "t3_alpha", reportedComments: 42 },
            rotation.ports,
        );
    });
});

describe(onPostDelete, (): void => {
    it("forgets a deleted post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const { devvit, rotation } = wired();
        await onPostDelete({ postId: "t3_alpha" }, devvit.context);

        expect(vi.mocked(forgetDeletedPost)).toHaveBeenCalledExactlyOnceWith("t3_alpha", rotation.ports.livePosts);
    });

    it.for<PostDeleteEvent>([{}, { postId: "" }])(
        "logs and stops when a deleted post has no ID (%j)",
        TEST_OPTIONS,
        async (event: PostDeleteEvent): Promise<void> => {
            expect.assertions(2);

            const warnSpy = silenceConsole("warn");
            await onPostDelete(event, wired().devvit.context);

            expect(warnSpy).toHaveBeenCalledExactlyOnceWith("Ignoring a PostDelete event without a post ID.");
            expect(vi.mocked(forgetDeletedPost)).not.toHaveBeenCalled();
        },
    );
});
