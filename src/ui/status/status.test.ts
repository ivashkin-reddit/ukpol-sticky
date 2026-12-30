import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import { createFakeChangeHistory } from "../../../tests/support/fakeChangeHistory.js";
import { freezeTime } from "../../../tests/support/fakeClock.js";
import { createFakeConfigurationPorts } from "../../../tests/support/fakeConfigurationPorts.js";
import { createCallerContext } from "../../../tests/support/fakeDevvitContext.js";
import { createFakeRotationPorts } from "../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG } from "../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../tests/support/silenceConsole.js";
import type { Caller } from "../../access/index.js";
import type { Change } from "../../changes/index.js";
import { bindStatus } from "../../composition/index.js";
import { changesPorts, configurationPorts, rotationPorts } from "../../composition/ports.js";
import type * as Composition from "../../composition/ports.js";
import type { DevvitContext } from "../../composition/ports.js";
import { getThreadConfigsStatus } from "../../configuration/index.js";
import type * as Configuration from "../../configuration/index.js";
import type { ThreadConfigsStatus } from "../../configuration/views.js";
import { findLivePostLink, getThreadStatuses } from "../../rotation/index.js";
import type * as Rotation from "../../rotation/index.js";
import type { ThreadStatuses } from "../../rotation/views.js";
import { onStatusForm, onStatusMenu } from "./status.js";
import { layOutStatus } from "./statusForm.js";
import type { StatusView } from "./statusForm.js";

vi.mock(import("../../composition/ports.js"), async (importOriginal): Promise<Partial<typeof Composition>> => ({
    accessPorts: (await importOriginal()).accessPorts,
    changesPorts: vi.fn<typeof changesPorts>(),
    configurationPorts: vi.fn<typeof configurationPorts>(),
    rotationPorts: vi.fn<typeof rotationPorts>(),
}));

vi.mock(import("../../configuration/index.js"), async (importOriginal): Promise<typeof Configuration> => ({
    ...(await importOriginal()),
    getThreadConfigsStatus: vi.fn<typeof getThreadConfigsStatus>(),
}));

vi.mock(import("../../rotation/index.js"), async (importOriginal): Promise<typeof Rotation> => ({
    ...(await importOriginal()),
    findLivePostLink: vi.fn<typeof findLivePostLink>(),
    getThreadStatuses: vi.fn<typeof getThreadStatuses>(),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const MODERATOR: Caller = { kind: "moderator", moderator: { username: "mod_user", permissions: ["all"] } };

const CHANGE: Change = {
    kind: "pin",
    at: new Date("2026-04-21T09:00:00Z"),
    moderator: "mod_user",
    action: "pinned",
    post: { id: "t3_ama", title: "AMA" },
    fromSlot: undefined,
    toSlot: 2,
    label: "Event",
    unpinned: undefined,
};

const CONFIG: ThreadConfigsStatus = {
    list: { kind: "readable", configs: [DAILY_CONFIG] },
    problems: [],
    backup: { kind: "current", savedAt: undefined },
};

const THREADS: ThreadStatuses = { threads: [], hourlyCheck: { scheduled: true, runs: undefined } };

interface Wiring {
    readonly context: DevvitContext;
    readonly rotation: FakeRotationPorts;
}

/** The status a moderator is shown now: `view`, laid out. */
function statusShown(view: Pick<StatusView, "changes" | "notice" | "threadConfigs" | "threads">): UiResponse {
    return { showForm: { name: "statusForm", form: layOutStatus({ ...view, now: new Date() }) } };
}

/** A request's context as of 10:00, the composition root building fake ports from it, and the status read. */
function wired(caller: Caller = MODERATOR): Wiring {
    freezeTime("2026-04-21T10:00:00Z");
    const { context } = createCallerContext(caller);
    const rotation = createFakeRotationPorts();
    vi.mocked(changesPorts).mockReturnValue(createFakeChangeHistory().store);
    vi.mocked(configurationPorts).mockReturnValue(createFakeConfigurationPorts().ports);
    vi.mocked(rotationPorts).mockReturnValue(rotation.ports);
    vi.mocked(getThreadConfigsStatus).mockResolvedValue(CONFIG);
    vi.mocked(getThreadStatuses).mockResolvedValue(THREADS);
    return { context, rotation };
}

describe(onStatusMenu, (): void => {
    it.for<readonly [string | undefined, string]>([
        ["someone", "Refused the status to u/someone: not a moderator of r/testsub."],
        [undefined, "Refused the status to a request with no user: not a moderator of r/testsub."],
    ])(
        "refuses a caller who is not a moderator (%s) before reading anything",
        TEST_OPTIONS,
        async ([username, line]: readonly [string | undefined, string]): Promise<void> => {
            expect.assertions(3);

            const warnSpy = silenceConsole("warn");
            const { context } = wired({ kind: "other", username });

            await expect(onStatusMenu({}, bindStatus(context))).resolves.toStrictEqual({
                showToast: "Only moderators of r/testsub can see Sticky Manager's status.",
            });
            expect(warnSpy).toHaveBeenCalledExactlyOnceWith(line);
            expect(vi.mocked(getThreadConfigsStatus)).not.toHaveBeenCalled();
        },
    );

    it(
        "shows a moderator the status of the thread configs the config page status read",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(3);

            const logSpy = silenceConsole("log");
            const { context, rotation } = wired();

            await expect(onStatusMenu({}, bindStatus(context))).resolves.toStrictEqual(
                statusShown({ changes: [], threadConfigs: CONFIG, threads: THREADS, notice: undefined }),
            );
            expect(
                vi
                    .mocked(getThreadStatuses)
                    .mock.calls.map(
                        ([configs, reads]: Readonly<Parameters<typeof getThreadStatuses>>): readonly unknown[] => [
                            configs,
                            reads.refreshJobs,
                        ],
                    ),
            ).toStrictEqual([
                [
                    [DAILY_CONFIG],
                    {
                        pending: rotation.ports.refreshJobs.pending,
                        hasHourlyCheck: rotation.ports.refreshJobs.hasHourlyCheck,
                    },
                ],
            ]);
            expect(logSpy).toHaveBeenCalledExactlyOnceWith(
                "Showed the status to u/mod_user: 0 thread configs, 0 need attention.",
            );
        },
    );

    it(
        "shows the config page alone when the stored thread configs cannot be read",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const { context } = wired();
            const unreadable: ThreadConfigsStatus = {
                list: { kind: "unreadable", reason: "not JSON" },
                problems: [],
                backup: { kind: "saved", savedAt: undefined },
            };

            vi.mocked(getThreadConfigsStatus).mockResolvedValue(unreadable);

            await expect(onStatusMenu({}, bindStatus(context))).resolves.toStrictEqual(
                statusShown({ changes: [], threadConfigs: unreadable, threads: undefined, notice: undefined }),
            );
            expect(vi.mocked(getThreadStatuses)).not.toHaveBeenCalled();
        },
    );

    it("shows the latest changes, newest first", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const { context } = wired();
        const older: Change = { ...CHANGE, at: new Date("2026-04-20T10:00:00Z") };
        vi.mocked(changesPorts).mockReturnValue(createFakeChangeHistory([older, CHANGE]).store);

        await expect(onStatusMenu({}, bindStatus(context))).resolves.toStrictEqual(
            statusShown({ changes: [CHANGE, older], threadConfigs: CONFIG, threads: THREADS, notice: undefined }),
        );
    });

    it(
        "shows the rest of the status, and logs why, when the change history cannot be read",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("log");
            const errorSpy = silenceConsole("error");
            const { context } = wired();
            const readError = new Error("Redis is down");
            const history = createFakeChangeHistory();
            history.all.mockRejectedValue(readError);
            vi.mocked(changesPorts).mockReturnValue(history.store);

            await expect(onStatusMenu({}, bindStatus(context))).resolves.toStrictEqual(
                statusShown({ changes: "unreadable", threadConfigs: CONFIG, threads: THREADS, notice: undefined }),
            );
            expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
                "The status could not read the change history:",
                "unexpected failure",
            );
        },
    );
});

describe(onStatusForm, (): void => {
    it("refuses a caller who is not a moderator before looking anything up", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        silenceConsole("warn");
        const { context } = wired({ kind: "other", username: "someone" });

        await expect(onStatusForm({ configName: "daily-thread" }, bindStatus(context))).resolves.toStrictEqual({
            showToast: "Only moderators of r/testsub can see Sticky Manager's status.",
        });
        expect(vi.mocked(findLivePostLink)).not.toHaveBeenCalled();
    });

    it("shows the status again when nothing was chosen", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const { context } = wired();

        await expect(onStatusForm({ configName: undefined }, bindStatus(context))).resolves.toStrictEqual(
            statusShown({ changes: [], threadConfigs: CONFIG, threads: THREADS, notice: undefined }),
        );
    });

    it("opens the chosen thread config's live post on Reddit, and logs it", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const logSpy = silenceConsole("log");
        const { context, rotation } = wired();

        vi.mocked(findLivePostLink).mockResolvedValue({ postId: "t3_daily", permalink: "/r/testsub/comments/daily/" });

        await expect(onStatusForm({ configName: "daily-thread" }, bindStatus(context))).resolves.toStrictEqual({
            navigateTo: "https://www.reddit.com/r/testsub/comments/daily/",
        });
        expect(
            vi
                .mocked(findLivePostLink)
                .mock.calls.map(([name, reads]: Readonly<Parameters<typeof findLivePostLink>>): readonly unknown[] => [
                    name,
                    reads.livePosts,
                ]),
        ).toStrictEqual([["daily-thread", { get: rotation.ports.livePosts.get }]]);
        expect(logSpy).toHaveBeenCalledExactlyOnceWith(
            "Opened live post t3_daily of thread config daily-thread for u/mod_user.",
        );
    });

    it(
        "shows the status again, saying so without repeating the choice, when the chosen thread config has no live post",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            silenceConsole("log");
            const { context } = wired();

            vi.mocked(findLivePostLink).mockResolvedValue(undefined);

            await expect(onStatusForm({ configName: "<script>" }, bindStatus(context))).resolves.toStrictEqual(
                statusShown({
                    changes: [],
                    threadConfigs: CONFIG,
                    threads: THREADS,
                    notice: "The thread config you chose has no live post now.",
                }),
            );
        },
    );

    it("says so, without detail, when the live post cannot be read", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const errorSpy = silenceConsole("error");
        const failure = new Error("Reddit is down");
        const { context } = wired();

        vi.mocked(findLivePostLink).mockRejectedValue(failure);

        await expect(onStatusForm({ configName: "daily-thread" }, bindStatus(context))).resolves.toStrictEqual({
            showToast: "Could not open that live post. Try again shortly.",
        });
        expect(errorSpy).toHaveBeenCalledExactlyOnceWith(
            "Could not open the live post of thread config daily-thread for u/mod_user:",
            "unexpected failure",
        );
    });
});
