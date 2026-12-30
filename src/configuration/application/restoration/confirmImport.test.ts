import { describe, expect, it } from "vitest";
import { backupRevisionId } from "../../../../tests/support/fakeBackup.js";
import { createFakeConfigurationPorts } from "../../../../tests/support/fakeConfigurationPorts.js";
import { writeBackupPage } from "../../codecs/backupFormat.js";
import type { ThreadConfig } from "../../domain/threadConfig.js";
import { confirmImport } from "./confirmImport.js";
import { reviewImport } from "./reviewImport.js";

const OPTIONS = { timeout: 1000 };
const ACTIVE: ThreadConfig = { name: "run", enabled: true, title: "Test", body: "Body", maxComments: 2 };
const SOURCE = { kind: "revision", revisionId: backupRevisionId(1) } as const;
function setup(configs: readonly ThreadConfig[]): ReturnType<typeof createFakeConfigurationPorts> {
    const content = writeBackupPage(configs, { savedAt: new Date("2026-12-01T10:00:00Z"), by: "mod", what: "saved" });
    return createFakeConfigurationPorts({
        backupRevisions: [{ revisionId: SOURCE.revisionId, content, author: "app", reason: "test" }],
    });
}

async function readRecovery(
    ports: ReturnType<typeof setup>["ports"],
): Promise<Extract<Awaited<ReturnType<typeof reviewImport>>, { kind: "recovery" }>> {
    const review = await reviewImport(SOURCE, ports);
    if (review.kind !== "recovery") {
        throw new Error("Missing recovery review");
    }
    return review;
}

describe(confirmImport, (): void => {
    it("does not grant a restart from the first review", OPTIONS, async (): Promise<void> => {
        expect.assertions(3);

        const fakes = setup([
            ACTIVE,
            { ...ACTIVE, name: "paused", enabled: false },
            { ...ACTIVE, name: "ended", enabled: false, ended: true },
        ]);
        const review = await readRecovery(fakes.ports);

        expect(review.names).toStrictEqual(["run"]);
        await expect(
            confirmImport(
                { source: SOURCE, token: review.token, next: "confirmRestart", moderator: "mod" },
                fakes.ports,
            ),
        ).resolves.toStrictEqual({ kind: "stale" });
        expect(fakes.threadConfigStore.begin).not.toHaveBeenCalled();
    });

    it("offers a valid paused restore despite an invalid running count", OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const fakes = setup(
            Array.from({ length: 11 }, (_unused, index): ThreadConfig => ({ ...ACTIVE, name: String(index) })),
        );
        const review = await reviewImport(SOURCE, fakes.ports);

        expect(review).toMatchObject({
            kind: "recovery",
            actions: ["restorePaused", "again"],
            problems: [],
            restartProblems: [{ kind: "tooManyRunning" }],
        });
        expect(fakes.threadConfigStore.begin).not.toHaveBeenCalled();
    });
});
