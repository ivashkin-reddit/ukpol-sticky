import { describe, expect, it } from "vitest";
import {
    lifecycleToken,
    livePostToken,
    readLifecycleToken,
    readLivePostToken,
    readSummaryToken,
    readThreadToken,
    summaryToken,
    threadToken,
} from "./threadTokens.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const FP = "0123456789abcdef";
const OTHER_FP = "fedcba9876543210";

describe("the threads forms' tokens", (): void => {
    it("binds a lifecycle confirmation to a post or its absence and refuses older tokens", TEST_OPTIONS, (): void => {
        expect.assertions(5);

        const configName = "live:one";

        expect(readLifecycleToken(lifecycleToken(FP, configName, "t3_post"))).toStrictEqual({
            fingerprint: FP,
            configName,
            postId: "t3_post",
        });
        expect(readLifecycleToken(lifecycleToken(FP, configName, null))).toStrictEqual({
            fingerprint: FP,
            configName,
            postId: null,
        });
        expect(readLifecycleToken(threadToken(FP, configName))).toBeUndefined();
        expect(readLifecycleToken(lifecycleToken(FP, configName, "t1_comment"))).toBeUndefined();
        expect(readThreadToken(lifecycleToken(FP, configName, null))).toBeUndefined();
    });

    it("carry a thread's fingerprint and any name, colons and newlines included", TEST_OPTIONS, (): void => {
        expect.assertions(3);

        expect(readThreadToken(threadToken(FP, "wc:01"))).toStrictEqual({
            fingerprint: FP,
            fields: [],
            configName: "wc:01",
        });
        expect(readThreadToken(threadToken(FP, "a\nb"))).toStrictEqual({
            fingerprint: FP,
            fields: [],
            configName: "a\nb",
        });
        // A name that reads like a field's fingerprint stays the name.
        expect(readThreadToken(threadToken(FP, "0123abcd:x"))).toStrictEqual({
            fingerprint: FP,
            fields: [],
            configName: "0123abcd:x",
        });
    });

    it("carry the fingerprint of each field the form shows, in order", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readThreadToken(threadToken(FP, "wc:01", ["0123abcd", "4567ef01"]))).toStrictEqual({
            fingerprint: FP,
            fields: ["0123abcd", "4567ef01"],
            configName: "wc:01",
        });
    });

    it("carry a live post's thread, post and text fingerprint", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(readLivePostToken(livePostToken(FP, "t3_abc", "a:b"))).toStrictEqual({
            fingerprint: FP,
            postId: "t3_abc",
            configName: "a:b",
        });
    });

    it("carry a summary's two fingerprints and its source, a revision's colon included", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        expect(readSummaryToken(summaryToken(FP, OTHER_FP, "paste"))).toStrictEqual({
            listFingerprint: FP,
            textFingerprint: OTHER_FP,
            source: "paste",
        });
        expect(readSummaryToken(summaryToken(FP, OTHER_FP, "rev:123e4567-e89b-12d3-a456-426614174000"))).toStrictEqual({
            listFingerprint: FP,
            textFingerprint: OTHER_FP,
            source: "rev:123e4567-e89b-12d3-a456-426614174000",
        });
    });

    it.for<readonly [string, string | undefined]>([
        ["nothing", undefined],
        ["text with no fingerprint", "regular-mt"],
        ["a short fingerprint", "0123456789abcde:regular-mt"],
        ["an uppercase fingerprint", "0123456789ABCDEF:regular-mt"],
        ["a fingerprint with no name", `${FP}::`],
        ["a token from before field fingerprints", `${FP}:regular-mt`],
        ["a field fingerprint of the wrong length", `${FP}:0123abc:regular-mt`],
        ["a live post token", livePostToken(FP, "t3_abc", "regular-mt")],
    ])("read %s as no thread", TEST_OPTIONS, ([, value]): void => {
        expect.assertions(1);

        expect(readThreadToken(value)).toBeUndefined();
    });

    it.for<readonly [string, string]>([
        ["a thread token", threadToken(FP, "regular-mt")],
        ["a post ID that is not a post's", `${FP}:t1_abc:regular-mt`],
        ["a post with no thread", `${FP}:t3_abc:`],
    ])("read %s as no live post", TEST_OPTIONS, ([, value]): void => {
        expect.assertions(1);

        expect(readLivePostToken(value)).toBeUndefined();
    });

    it.for<readonly [string, string]>([
        ["a thread token", threadToken(FP, "regular-mt")],
        ["a summary with no source", `${FP}:${OTHER_FP}:`],
    ])("read %s as no summary", TEST_OPTIONS, ([, value]): void => {
        expect.assertions(1);

        expect(readSummaryToken(value)).toBeUndefined();
    });
});
