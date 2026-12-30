import { describe, expect, it, vi } from "vitest";
import { createFakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import type { FakeRotationPorts } from "../../../../tests/support/fakeRotationPorts.js";
import { DAILY_CONFIG, DISABLED_CONFIG } from "../../../../tests/support/rotationFixtures.js";
import { silenceConsole } from "../../../../tests/support/silenceConsole.js";
import { writesMade } from "../../../../tests/support/writes.js";
import { getThreadStatuses } from "./threadStatus.js";

const TEST_OPTIONS = { timeout: 1000 };
async function interrupted(kind: string): Promise<FakeRotationPorts> {
    const fakes = createFakeRotationPorts([DISABLED_CONFIG]);
    if (kind === "resumeHandover") {
        fakes.livePosts.handovers.mockResolvedValue({ "disabled-thread": { newPostId: "t3_new" } });
    } else {
        const { name } = DISABLED_CONFIG;
        await fakes.journal.store(name, {
            kind: "post",
            started: Date.now(),
            attempt: "once",
            version: "v1",
            manual: false,
            ...(kind === "resumeWrite" ? { result: "t3_new" } : {}),
        });
    }

    return fakes;
}

describe(getThreadStatuses, (): void => {
    it.for(["resumeWrite", "reviewWrite", "resumeHandover"])(
        "reports %s without doing recovery work",
        TEST_OPTIONS,
        async (kind): Promise<void> => {
            expect.assertions(2);

            const fakes = await interrupted(kind);
            const status = await getThreadStatuses([DISABLED_CONFIG], fakes.ports);

            expect(status.threads[0]).toMatchObject({ kind: "readable", attention: [{ kind }] });
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );

    it(
        "isolates a publication window failure and skips the window for a paused thread",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(2);

            silenceConsole("error");
            const fakes = createFakeRotationPorts([DAILY_CONFIG, DISABLED_CONFIG]);
            const journal = {
                ...fakes.journal,
                window: vi.fn<typeof fakes.journal.window>().mockRejectedValue(new Error("Offline")),
            };
            const status = await getThreadStatuses([DAILY_CONFIG, DISABLED_CONFIG], { ...fakes.ports, journal });

            expect(status.threads.map((thread): string => thread.kind)).toStrictEqual(["unreadable", "readable"]);
            expect(writesMade(fakes.writes)).toStrictEqual([]);
        },
    );
});
