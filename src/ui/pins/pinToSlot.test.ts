import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import { createFakeChangeHistory } from "../../../tests/support/fakeChangeHistory.js";
import type { FakeChangeHistory } from "../../../tests/support/fakeChangeHistory.js";
import { freezeTime } from "../../../tests/support/fakeClock.js";
import { createCallerContext } from "../../../tests/support/fakeDevvitContext.js";
import { createFakeHighlights, fakeManagedPostLock, unlabelled } from "../../../tests/support/fakeHighlights.js";
import type { FakeHighlights } from "../../../tests/support/fakeHighlights.js";
import { createFakeRotationPorts } from "../../../tests/support/fakeRotationPorts.js";
import { fieldNamed } from "../../../tests/support/formFields.js";
import { STICKY_CONFIG } from "../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import type { Caller } from "../../access/index.js";
import { bindPin } from "../../composition/index.js";
import { highlightsPorts, managedLookup } from "../../composition/ports.js";
import type * as Composition from "../../composition/ports.js";
import type { DevvitContext } from "../../composition/ports.js";
import type { Highlight } from "../../highlights/index.js";
import { layOutPinForm } from "./pinForm.js";
import type { PinView } from "./pinForm.js";
import { onPinForm, onPinMenu } from "./pinToSlot.js";
import type { PinFormEvent } from "./pinToSlot.js";

vi.mock(import("../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    highlightsPorts: vi.fn<typeof highlightsPorts>(),
    managedLookup: vi.fn<typeof managedLookup>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const POSTER: Caller = { kind: "moderator", moderator: { username: "mod_user", permissions: ["posts"] } };
const AMA = { id: "t3_ama", title: "Title of t3_ama" };
const FORM: PinFormEvent = { postId: "t3_ama", slot: "2", label: "event", confirmUnpin: undefined };

interface PinWorld {
    readonly context: DevvitContext;
    readonly highlights: FakeHighlights;
    readonly history: FakeChangeHistory;
}

/** A request's context, its caller `caller`, over the highlights `initial`; t3_foreign is another subreddit's post. */
function pinWorld(caller: Caller, initial: readonly Highlight[] = unlabelled("t3_w"), busy = false): PinWorld {
    freezeTime("2026-11-11T22:31:00Z");
    const { context } = createCallerContext(caller);
    const highlights = createFakeHighlights(initial, ["t3_foreign"]);
    const history = createFakeChangeHistory();
    const rotation = createFakeRotationPorts([STICKY_CONFIG], {
        all: async (): Promise<Readonly<Record<string, string>>> =>
            await Promise.resolve({ "sticky-thread": "t3_live" }),
    });
    vi.mocked(highlightsPorts).mockReturnValue({
        highlightLock: highlights.highlightLock,
        highlights: highlights.highlights,
        managedPostLock: fakeManagedPostLock(busy),
        changeHistory: history.store,
    });
    vi.mocked(managedLookup).mockReturnValue(rotation.ports);
    return { context, highlights, history };
}

function formFor(view: Partial<PinView>): UiResponse {
    return {
        showForm: {
            name: "pinForm",
            form: layOutPinForm({
                post: AMA,
                highlights: {
                    entries: [{ post: { id: "t3_w", title: "Title of t3_w" }, label: undefined }],
                    wouldUnpin: undefined,
                },
                managedBy: undefined,
                notice: undefined,
                ...view,
            }),
        },
    };
}

describe(onPinMenu, (): void => {
    it("refuses a caller who is not a moderator before reading anything", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const warnSpy = silenceConsole("warn");
        const world = pinWorld({ kind: "other", username: "someone" });

        await expect(onPinMenu({ postId: "t3_ama" }, bindPin(world.context))).resolves.toStrictEqual({
            showToast: "Only moderators of r/testsub can pin with Sticky Manager.",
        });
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
            "Refused Pin to slot to u/someone: not a moderator of r/testsub.",
        );
        expect(world.highlights.readPost).not.toHaveBeenCalled();
    });

    it(
        "refuses a moderator without the Everything or Posts permission before reading anything",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const world = pinWorld({ kind: "moderator", moderator: { username: "wiki_mod", permissions: ["wiki"] } });

            await expect(onPinMenu({ postId: "t3_ama" }, bindPin(world.context))).resolves.toStrictEqual({
                showToast: "Pinning with Sticky Manager needs the Everything or Posts moderator permission.",
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(
                "Refused Pin to slot to u/wiki_mod: needs the Everything or Posts permission.",
            );
            expect(world.highlights.readPost).not.toHaveBeenCalled();
        },
    );

    it.for([undefined, "t3_foreign"])(
        "refuses the post %s, which is not this subreddit's",
        TEST_OPTIONS,
        async (postId: string | undefined): Promise<void> => {
            expect.assertions(1);

            const world = pinWorld(POSTER);

            await expect(onPinMenu({ postId }, bindPin(world.context))).resolves.toStrictEqual({
                showToast: "That post is not in r/testsub.",
            });
        },
    );

    it("shows the pin form for a post of this subreddit", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = pinWorld(POSTER);

        await expect(onPinMenu({ postId: "t3_ama" }, bindPin(world.context))).resolves.toStrictEqual(formFor({}));
    });

    it("notes a managed thread's live post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = pinWorld(POSTER);

        await expect(onPinMenu({ postId: "t3_live" }, bindPin(world.context))).resolves.toStrictEqual(
            formFor({
                post: { id: "t3_live", title: "Title of t3_live" },
                managedBy: { configName: "sticky-thread", pin: { kind: "keepSlot" } },
            }),
        );
    });
});

describe(onPinForm, (): void => {
    it("pins the post, logs it, records it and says so", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const world = pinWorld(POSTER);

        await expect(onPinForm(FORM, bindPin(world.context))).resolves.toStrictEqual({
            showToast: 'Pinned "Title of t3_ama" to slot 2.',
        });
        expect(logSpy).toHaveBeenCalledExactlyOnceWith("u/mod_user pinned post t3_ama to slot 2 (Event).");
        expect(world.history.add).toHaveBeenCalledExactlyOnceWith({
            kind: "pin",
            at: new Date("2026-11-11T22:31:00Z"),
            moderator: "mod_user",
            action: "pinned",
            post: AMA,
            fromSlot: undefined,
            toSlot: 2,
            label: "Event",
            unpinned: undefined,
        });
    });

    it(
        "says nothing changed, recording nothing, for a post already in place",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const world = pinWorld(POSTER, [...unlabelled("t3_w"), { postId: "t3_ama", label: "event" }]);

            await expect(onPinForm(FORM, bindPin(world.context))).resolves.toStrictEqual({
                showToast: "Nothing to change.",
            });
            expect(world.history.add).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "u/mod_user chose what post t3_ama already had, so Pin to slot changed nothing.",
            );
        },
    );

    it.for<Partial<PinFormEvent>>([
        { slot: "7" },
        { slot: "02" },
        { slot: undefined },
        { label: "pinned" },
        { label: undefined },
    ])(
        "shows the form again, pinning nothing, for the choice %o, which the form never offers",
        TEST_OPTIONS,
        async (choice: Partial<PinFormEvent>): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const world = pinWorld(POSTER);

            await expect(onPinForm({ ...FORM, ...choice }, bindPin(world.context))).resolves.toStrictEqual(formFor({}));
            expect(world.highlights.pin).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "Showed the pin form for post t3_ama to u/mod_user again: its slot or label is not one the form offers.",
            );
        },
    );

    it("unpins for Not pinned and None", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = pinWorld(POSTER, unlabelled("t3_ama"));

        await expect(
            onPinForm({ ...FORM, slot: "none", label: "none" }, bindPin(world.context)),
        ).resolves.toStrictEqual({
            showToast: 'Unpinned "Title of t3_ama".',
        });
    });

    it.for<readonly [string | undefined, string]>([
        [undefined, "nothing was confirmed"],
        ["t3_e", "another post was confirmed"],
    ])(
        "shows the form again with the post Reddit would unpin when all six are taken, having confirmed %s",
        TEST_OPTIONS,
        async ([confirmUnpin, confirmed]: readonly [string | undefined, string]): Promise<void> => {
            expect.assertions(5);

            const logSpy = silenceConsole("log");
            const six = unlabelled("t3_a", "t3_b", "t3_c", "t3_d", "t3_e", "t3_f");
            const world = pinWorld(POSTER, six);
            const response = await onPinForm({ ...FORM, confirmUnpin }, bindPin(world.context));

            expect(response.showForm?.form.description).toBe(
                'Pin this post into one of the subreddit\'s six highlight slots, or unpin it. Pinning this post unpins "Title of t3_f": choose below what to do.',
            );
            expect(world.highlights.pin).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                `Showed the pin form for post t3_ama to u/mod_user again: pinning it would unpin t3_f, and ${confirmed}.`,
            );
            expect(fieldNamed(response.showForm?.form.fields ?? [], "slot")?.defaultValue).toStrictEqual(["2"]);
            expect(fieldNamed(response.showForm?.form.fields ?? [], "label")?.defaultValue).toStrictEqual(["event"]);
        },
    );

    it(
        "pins nothing, and says what stays, when the moderator chose to keep the highlights",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const world = pinWorld(POSTER, unlabelled("t3_a", "t3_b", "t3_c", "t3_d", "t3_e", "t3_f"));

            await expect(onPinForm({ ...FORM, confirmUnpin: "keep" }, bindPin(world.context))).resolves.toStrictEqual({
                showToast: 'Nothing pinned: "Title of t3_f" stays pinned.',
            });
            expect(world.highlights.pin).not.toHaveBeenCalled();
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "u/mod_user chose to keep the highlights as they are, so post t3_ama was not pinned.",
            );
        },
    );

    it("asks the moderator to try again while the thread lock is held", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const logSpy = silenceConsole("log");
        const world = pinWorld(POSTER, unlabelled("t3_w"), true);

        await expect(onPinForm(FORM, bindPin(world.context))).resolves.toStrictEqual({
            showToast: "The thread or highlights are changing. Try again in a minute.",
        });
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "u/mod_user could not pin post t3_ama: its thread or the highlights are changing.",
        );
    });

    it("refuses a post of another subreddit", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = pinWorld(POSTER);

        await expect(onPinForm({ ...FORM, postId: "t3_foreign" }, bindPin(world.context))).resolves.toStrictEqual({
            showToast: "That post is not in r/testsub.",
        });
    });
});
