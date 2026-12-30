import { describe, expect, it } from "vitest";
import {
    readAddFormEvent,
    readDeleteFormEvent,
    readImportFormEvent,
    readImportSummaryFormEvent,
    readLivePostTextFormEvent,
    readTextFormEvent,
    readThreadFormEvent,
    readThreadsFormEvent,
} from "./requestBodies.js";
import type { JsonObject } from "./requestBodies.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const TOKEN = "0123456789abcdef:regular-mt";

/** A body whose every field has a type no threads form submits: each reads as absent. */
const MISTYPED: JsonObject = {
    open: "thread:a",
    thread: TOKEN,
    title: ["Weekly"],
    frequency: "sundays",
    postTime: 1600,
    maxComments: "500",
    pin: ["1", "2"],
    lockOnRefresh: "true",
    then: [42],
    name: 12,
    body: ["Body"],
    endNote: { text: "note" },
    ownText: "keep",
    livePost: "a",
    text: null,
    confirm: "delete",
    start: "running",
    source: "paste",
    yaml: ["- name: a"],
    summaryOf: "token",
    next: "replace",
};

describe("the threads forms' readers", (): void => {
    it(
        "read a thread form's selects as one string, its strings, its cap as a number and its lock as a boolean",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            expect(
                readThreadFormEvent({
                    thread: [TOKEN],
                    title: "Weekly",
                    frequency: ["sundays"],
                    postTime: "16:00",
                    maxComments: 500,
                    pin: ["keep"],
                    lockOnRefresh: false,
                    then: ["save-pause"],
                    extra: "ignored",
                }),
            ).toStrictEqual({
                thread: TOKEN,
                title: "Weekly",
                frequency: "sundays",
                postTime: "16:00",
                maxComments: 500,
                ageLimit: undefined,
                pin: "keep",
                lockOnRefresh: false,
                then: "save-pause",
            });
        },
    );

    it("read a number field left empty, which Reddit's client submits as 0, as absent", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const thread = readThreadFormEvent({ maxComments: 0, ageLimit: 0 });
        const add = readAddFormEvent({ maxComments: 0, ageLimit: 0 });

        expect([thread.maxComments, thread.ageLimit]).toStrictEqual([undefined, undefined]);
        expect([add.maxComments, add.ageLimit]).toStrictEqual([undefined, undefined]);
    });

    it("read an absent paragraph as absent", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(readTextFormEvent({ thread: [TOKEN], body: "Body" })).toStrictEqual({
            thread: TOKEN,
            body: "Body",
            endNote: undefined,
            finalNote: undefined,
            ownText: undefined,
        });
        expect(readImportSummaryFormEvent({ summaryOf: ["token"], next: ["again"] })).toStrictEqual({
            summaryOf: "token",
            yaml: undefined,
            next: "again",
        });
    });

    it.for<readonly [string, (body: JsonObject) => Readonly<Record<string, unknown>>]>([
        ["the threads form's", readThreadsFormEvent],
        ["a thread form's", readThreadFormEvent],
        ["a text form's", readTextFormEvent],
        ["a live post text form's", readLivePostTextFormEvent],
        ["a delete form's", readDeleteFormEvent],
        ["an add form's", readAddFormEvent],
        ["an import form's", readImportFormEvent],
        ["an import summary form's", readImportSummaryFormEvent],
    ])("read every field of %s mistyped body as absent", TEST_OPTIONS, ([, read]): void => {
        expect.assertions(1);

        const event = read(MISTYPED);

        expect(Object.values(event)).toStrictEqual(Object.keys(event).map((): undefined => undefined));
    });

    it("read the other forms' fields as each submits them", TEST_OPTIONS, (): void => {
        expect.assertions(5);

        expect(readThreadsFormEvent({ open: ["action:add"], threads: "a: paused" })).toStrictEqual({
            open: "action:add",
        });
        expect(readLivePostTextFormEvent({ livePost: ["token"], text: "Own text" })).toStrictEqual({
            livePost: "token",
            text: "Own text",
        });
        expect(readDeleteFormEvent({ thread: [TOKEN], confirm: ["keep"] })).toStrictEqual({
            thread: TOKEN,
            confirm: "keep",
        });
        expect(
            readAddFormEvent({
                name: "wc-12",
                maxComments: 5,
                lockOnRefresh: true,
                body: "B",
                endNote: "E",
                start: ["paused"],
            }),
        ).toMatchObject({
            name: "wc-12",
            maxComments: 5,
            lockOnRefresh: true,
            body: "B",
            endNote: "E",
            start: "paused",
        });
        expect(readImportFormEvent({ source: ["rev:abc"], yaml: "text" })).toStrictEqual({
            source: "rev:abc",
            yaml: "text",
        });
    });
});
