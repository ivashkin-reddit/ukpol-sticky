import { describe, it, expect } from "vitest";
import { createFakeDevvitContext } from "../../tests/support/fakeDevvitContext.js";
import { bindStatus, bindHelp, bindPin } from "./menus.js";

const OPTIONS = { timeout: 1000 };

describe("request authority", (): void => {
    it("only gives Help a caller lookup and community name", OPTIONS, (): void => {
        expect.assertions(1);
        expect(
            Object.keys(bindHelp(createFakeDevvitContext().context)).toSorted((first: string, second: string): number =>
                first.localeCompare(second),
            ),
        ).toStrictEqual(["identifyCaller", "subredditName"]);
    });

    it("only gives Status moderator queries", OPTIONS, (): void => {
        expect.assertions(1);
        expect(
            Object.keys(bindStatus(createFakeDevvitContext().context)).toSorted(
                (first: string, second: string): number => first.localeCompare(second),
            ),
        ).toStrictEqual([
            "findLivePostLink",
            "getThreadConfigsStatus",
            "getThreadStatuses",
            "identifyCaller",
            "readLatestChanges",
            "subredditName",
        ]);
    });

    it("limits Pin to slot to a single command and its checks", OPTIONS, (): void => {
        expect.assertions(1);
        expect(
            Object.keys(bindPin(createFakeDevvitContext().context)).toSorted((first: string, second: string): number =>
                first.localeCompare(second),
            ),
        ).toStrictEqual([
            "authoriseManager",
            "describeHighlights",
            "findManagingThread",
            "pinToSlot",
            "readPinTarget",
            "subredditName",
        ]);
    });
});
