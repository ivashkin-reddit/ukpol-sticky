import { describe, expect, it } from "vitest";
import { freezeTime } from "../../../tests/support/fakeClock.js";
import { createFakeDevvitContext } from "../../../tests/support/fakeDevvitContext.js";
import { schedulerBackupJobs } from "./schedulerBackupJobs.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(schedulerBackupJobs, (): void => {
    it(
        "requests the backup page's write as a job named WriteBackupPage, to run now",
        TEST_OPTIONS,
        async (): Promise<void> => {
            expect.assertions(1);

            freezeTime("2026-12-15T05:00:00Z");
            const { scheduler } = createFakeDevvitContext();

            await schedulerBackupJobs(scheduler).request();

            expect(scheduler.runJob).toHaveBeenCalledExactlyOnceWith({
                name: "WriteBackupPage",
                runAt: new Date("2026-12-15T05:00:00Z"),
            });
        },
    );
});
