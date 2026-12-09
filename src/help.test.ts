import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import { createFakeDevvitContext } from "../tests/support/fakeDevvitContext.js";
import { silenceConsole } from "../tests/support/silenceConsole.js";
import { onHelpForm, onHelpMenu } from "./help.js";
import { HELP_FORM_NAME, layOutHelp } from "./helpForm.js";
import { FULL_GUIDE, FULL_GUIDE_URL, GETTING_STARTED, HELP_TOPICS } from "./helpTopics.js";
import type { HelpTopic } from "./helpTopics.js";
import { identifyCaller } from "./moderators.js";
import type * as Moderators from "./moderators.js";
import type { Caller } from "./moderators.js";
import { FORM_UNREADABLE_NOTICE } from "./threadText.js";

vi.mock(import("./moderators.js"), (): Partial<typeof Moderators> => ({
    identifyCaller: vi.fn<typeof identifyCaller>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

/** Any moderator may read help: this one has no permissions at all. */
const MODERATOR: Caller = { kind: "moderator", moderator: { username: "mod_user", permissions: [] } };
const REFUSAL: UiResponse = { showToast: "Only moderators of r/testsub can see Sticky Manager's help." };

function helpShown(topic: HelpTopic, notice: string | undefined): UiResponse {
    return { showForm: { name: HELP_FORM_NAME, form: layOutHelp(topic, notice) } };
}

describe(onHelpMenu, (): void => {
    it.for<readonly [string | undefined, string]>([
        ["someone", "Refused help to u/someone: not a moderator of r/testsub."],
        [undefined, "Refused help to a request with no user: not a moderator of r/testsub."],
    ])("refuses a caller who is not a moderator (%s)", TEST_OPTIONS, async ([username, line]): Promise<void> => {
        expect.assertions(2);

        const warnSpy = silenceConsole("warn");
        vi.mocked(identifyCaller).mockResolvedValue({ kind: "other", username });

        await expect(onHelpMenu({}, createFakeDevvitContext().context)).resolves.toStrictEqual(REFUSAL);
        expect(warnSpy).toHaveBeenCalledExactlyOnceWith(line);
    });

    it("shows any moderator Getting started, and logs nothing", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const logSpy = silenceConsole("log");
        vi.mocked(identifyCaller).mockResolvedValue(MODERATOR);

        await expect(onHelpMenu({}, createFakeDevvitContext().context)).resolves.toStrictEqual(
            helpShown(GETTING_STARTED, undefined),
        );
        expect(logSpy).not.toHaveBeenCalled();
    });
});

describe(onHelpForm, (): void => {
    it.for(HELP_TOPICS)("shows the $label topic chosen", TEST_OPTIONS, async (topic: HelpTopic): Promise<void> => {
        expect.assertions(1);

        vi.mocked(identifyCaller).mockResolvedValue(MODERATOR);

        await expect(onHelpForm({ topic: topic.id }, createFakeDevvitContext().context)).resolves.toStrictEqual(
            helpShown(topic, undefined),
        );
    });

    it("navigates to the full guide's fixed URL", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        vi.mocked(identifyCaller).mockResolvedValue(MODERATOR);

        await expect(onHelpForm({ topic: FULL_GUIDE.id }, createFakeDevvitContext().context)).resolves.toStrictEqual({
            navigateTo: FULL_GUIDE_URL,
        });
    });

    it.for<readonly [string, string | undefined]>([
        ["a topic no form offers", "https://example.com"],
        ["no topic", undefined],
    ])(
        "answers %s with Getting started, saying the form could not be read",
        TEST_OPTIONS,
        async ([, topic]): Promise<void> => {
            expect.assertions(1);

            vi.mocked(identifyCaller).mockResolvedValue(MODERATOR);

            await expect(onHelpForm({ topic }, createFakeDevvitContext().context)).resolves.toStrictEqual(
                helpShown(GETTING_STARTED, FORM_UNREADABLE_NOTICE),
            );
        },
    );

    it("refuses a caller who is not a moderator, even to the full guide", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("warn");
        vi.mocked(identifyCaller).mockResolvedValue({ kind: "other", username: "someone" });

        await expect(onHelpForm({ topic: FULL_GUIDE.id }, createFakeDevvitContext().context)).resolves.toStrictEqual(
            REFUSAL,
        );
    });
});
