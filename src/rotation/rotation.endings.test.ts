import { describe, expect, it } from "vitest";
import { createFakeRotationPorts } from "../../tests/support/fakeRotationPorts.js";
import { silenceConsole } from "../../tests/support/silenceConsole.js";
import { forgetDeletedPost } from "./rotation.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe("forgetDeletedPost and endings", (): void => {
    it("forgets an unfinished ending whose post was deleted, and says so", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(2);

        const logSpy = silenceConsole("log");
        const fakes = createFakeRotationPorts();
        fakes.livePosts.endings.mockResolvedValue({ budget: { postId: "t3_gone", finalNote: "" } });

        await forgetDeletedPost("t3_gone", fakes.ports.livePosts);

        expect(fakes.livePosts.forgetEnding).toHaveBeenCalledExactlyOnceWith("budget");
        expect(logSpy).toHaveBeenCalledWith(
            "Post t3_gone was deleted, so the ending of thread config budget is forgotten.",
        );
    });

    it("keeps an ending of another post", TEST_OPTIONS, async (): Promise<void> => {
        expect.assertions(1);

        silenceConsole("log");
        const fakes = createFakeRotationPorts();
        fakes.livePosts.endings.mockResolvedValue({ budget: { postId: "t3_live", finalNote: "" } });

        await forgetDeletedPost("t3_gone", fakes.ports.livePosts);

        expect(fakes.livePosts.forgetEnding).not.toHaveBeenCalled();
    });
});
