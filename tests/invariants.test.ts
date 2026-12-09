import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// INVARIANTS.md cites the code that keeps each guarantee and the tests that check it. A rename, or a reworded test
// title, would leave a citation naming nothing; this fails on one instead.

// Each case reads one file; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const ROOT = new URL("../", import.meta.url);

/** A link to a file in the repository, and the test title quoted after it, as `[name](path): "title"`. */
const CITATION = /\]\((?<path>[^\s#\)]+)(?:#[^\)]*)?\)(?:: "(?<title>[^"]+)")?/gv;

/** A cited path, and the test title quoted after it; "" when none is. */
type Citation = readonly [path: string, title: string];

/** Every citation in `text`, in order. */
function citationsOf(text: string): readonly Citation[] {
    const citations: Citation[] = [];
    for (const { groups } of text.matchAll(CITATION)) {
        const path = groups?.["path"];
        if (path !== undefined) {
            citations.push([path, groups?.["title"] ?? ""]);
        }
    }

    return citations;
}

const CITATIONS = citationsOf(readFileSync(new URL("INVARIANTS.md", ROOT), "utf8"));

describe("the citations in INVARIANTS.md", (): void => {
    it("are found", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(CITATIONS.length).toBeGreaterThan(0);
    });

    it.for(CITATIONS)(
        "name %s, which holds the test title quoted after it: %s",
        TEST_OPTIONS,
        ([path, title]): void => {
            expect.assertions(2);

            const file = new URL(path, ROOT);

            expect(existsSync(file)).toBe(true);
            expect(readFileSync(file, "utf8")).toContain(title);
        },
    );
});
