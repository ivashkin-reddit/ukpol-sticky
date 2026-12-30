import { describe, expect, it, vi } from "vitest";
import { optionValues } from "../../../../tests/support/formFields.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { LIVE_POST_ID, REGULAR_MT, shown, threadsWorld, WC_01 } from "../../../../tests/support/threadsWorld.js";
import type { ThreadEntry } from "../../../changes/index.js";
import { bindThreads } from "../../../composition/index.js";
import type { configurationPorts, rotationPorts } from "../../../composition/ports.js";
import type * as Composition from "../../../composition/ports.js";
import { fingerprint } from "../../../configuration/index.js";
import type { ThreadConfig } from "../../../configuration/index.js";
import type { OwnTextRecord } from "../../../rotation/views.js";
import { onLivePostTextForm } from "../editing/editLivePostText.js";
import { onTextForm } from "../editing/editTexts.js";
import { onThreadForm } from "../editing/editThread.js";
import type { ThreadFormEvent } from "../editing/editThread.js";
import { settingsFieldFingerprints, textFieldFingerprints } from "../fields/threadMerge.js";
import { lifecycleToken, livePostToken, threadToken } from "../fields/threadTokens.js";
import { onEndNowForm } from "../lifecycle/endNow.js";

// A form shown again before its change reaches the change path (a value it does not take, a question to answer, an
// empty text) keeps the token it opened with. Stamped with the thread as it stands now instead, its next submission
// would pass the change path's check and silently undo whatever another moderator saved in between (INVARIANTS.md,
// "A form acts on what its moderator saw").

vi.mock(import("../../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** regular-mt as another moderator saved it after each form here opened: a new title and end note. */
const THEIRS: ThreadConfig = { ...REGULAR_MT, title: "Theirs", endNote: "Their end note." };
const THEIR_ENTRY: ThreadEntry = {
    kind: "thread",
    at: new Date("2026-11-15T09:58:00Z"),
    moderator: "other_mod",
    action: "changed",
    configName: "regular-mt",
    fields: [{ field: "title", before: REGULAR_MT.title, after: "Theirs" }],
};
/** Own text a moderator set on regular-mt's live post. */
const OWN_TEXT: OwnTextRecord = {
    configName: "regular-mt",
    moderator: "mod_user",
    at: new Date("2026-11-15T09:00:00Z"),
};
const SETTINGS_OPENED = threadToken(fingerprint(REGULAR_MT), "regular-mt", settingsFieldFingerprints(REGULAR_MT));

function changedSince(): ReturnType<typeof threadsWorld> {
    return threadsWorld({ configuration: { storedConfigs: [THEIRS, WC_01], changes: [THEIR_ENTRY] } });
}

/** regular-mt's thread form as opened before their change, submitted with `fields`. */
function settingsSubmitted(fields: Partial<ThreadFormEvent>): ThreadFormEvent {
    return {
        thread: SETTINGS_OPENED,
        title: REGULAR_MT.title,
        frequency: "sundays",
        postTime: "16:00",
        maxComments: 500,
        ageLimit: undefined,
        pin: "1",
        lockOnRefresh: false,
        then: "save",
        ...fields,
    };
}

describe("a form shown again before its change is checked", (): void => {
    it(
        "keeps the thread form as it opened after a value it does not take, so the next save conflicts",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            silenceConsole("log");
            silenceConsole("warn");
            const world = changedSince();

            const reshown = shown(
                await onThreadForm(settingsSubmitted({ maxComments: undefined }), bindThreads(world.context)),
            );
            const [token] = optionValues(reshown.fields, "thread");
            await onThreadForm(settingsSubmitted({ thread: token }), bindThreads(world.context));

            expect(token).toBe(SETTINGS_OPENED);
            expect(world.configuration.threadConfigStore.commit).not.toHaveBeenCalled();
            expect(world.configuration.storedConfigs()?.[0]?.title).toBe("Theirs");
        },
    );

    it.for<readonly [string, Readonly<{ body: string; ownText: OwnTextRecord | undefined }>]>([
        ["asking whether a new body replaces the live post's own text", { body: "New body", ownText: OWN_TEXT }],
        ["refusing an empty body", { body: "", ownText: undefined }],
    ])("keeps the text form as it opened when %s", TEST_OPTIONS, async ([, { body, ownText }]): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const world = changedSince();
        world.rotation.livePosts.getOwnText.mockResolvedValue(ownText);

        const opened = threadToken(fingerprint(REGULAR_MT), "regular-mt", textFieldFingerprints(REGULAR_MT));
        const reshown = shown(
            await onTextForm(
                { thread: opened, body, endNote: undefined, finalNote: undefined, ownText: undefined },
                bindThreads(world.context),
            ),
        );

        expect(optionValues(reshown.fields, "thread")).toStrictEqual([opened]);
    });

    it("keeps the End now form as it opened when no choice was made", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const world = changedSince();
        const opened = lifecycleToken(fingerprint(REGULAR_MT), "regular-mt", LIVE_POST_ID);

        const reshown = shown(
            await onEndNowForm(
                { thread: opened, finalNote: undefined, confirm: undefined },
                bindThreads(world.context),
            ),
        );

        expect(optionValues(reshown.fields, "thread")).toStrictEqual([opened]);
    });

    it("keeps the live post text form as it opened when its text is empty", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        const world = threadsWorld({ liveBody: "Their own text" });
        const opened = livePostToken(fingerprint("Body"), LIVE_POST_ID, "regular-mt");

        const reshown = shown(
            await onLivePostTextForm({ livePost: opened, text: undefined }, bindThreads(world.context)),
        );

        expect(optionValues(reshown.fields, "livePost")).toStrictEqual([opened]);
    });
});

describe("a change during form redisplay", (): void => {
    it("binds merged settings to the version used for the merge", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const { actions } = threadsWorld({ configuration: { storedConfigs: [{ ...THEIRS, postTime: "14:30" }] } });
        vi.spyOn(actions, "saveOrReview").mockResolvedValue({
            kind: "conflict",
            current: THEIRS,
            lastChange: THEIR_ENTRY,
        });
        const form = shown(await onThreadForm(settingsSubmitted({ maxComments: 1000 }), actions));

        expect(optionValues(form.fields, "thread")).toStrictEqual([
            threadToken(fingerprint(THEIRS), "regular-mt", settingsFieldFingerprints(THEIRS)),
        ]);
    });

    it("binds merged texts to the version used for the merge", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const { actions } = threadsWorld({ configuration: { storedConfigs: [{ ...THEIRS, endNote: "Later." }] } });
        vi.spyOn(actions, "editText").mockResolvedValue({ kind: "conflict", current: THEIRS, lastChange: THEIR_ENTRY });
        const thread = threadToken(fingerprint(REGULAR_MT), "regular-mt", textFieldFingerprints(REGULAR_MT));
        const form = shown(
            await onTextForm(
                {
                    thread,
                    body: "New body",
                    endNote: REGULAR_MT.endNote ?? undefined,
                    finalNote: undefined,
                    ownText: undefined,
                },
                actions,
            ),
        );

        expect(optionValues(form.fields, "thread")).toStrictEqual([
            threadToken(fingerprint(THEIRS), "regular-mt", textFieldFingerprints(THEIRS)),
        ]);
    });

    it("keeps the original version after a list check refuses the edit", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        const { actions } = changedSince();
        vi.spyOn(actions, "saveOrReview").mockResolvedValue({
            kind: "refused",
            problems: [{ kind: "pendingWrite", configName: "regular-mt" }],
        });
        const form = shown(await onThreadForm(settingsSubmitted({ title: "Mine" }), actions));

        expect(optionValues(form.fields, "thread")).toStrictEqual([SETTINGS_OPENED]);
    });
});
