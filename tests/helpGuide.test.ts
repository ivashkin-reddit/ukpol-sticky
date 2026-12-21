import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELP_TOPICS } from "../src/ui/help/helpTopics.js";
import type { HelpTopic } from "../src/ui/help/helpTopics.js";

// Each help topic summarises one README section, and names it: the README must still have it, in the topics' order.

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const README = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const HEADING = /^#{1,6} (?<heading>.+)$/v;

/** README.md's headings, at every level, in order. */
const HEADINGS: readonly string[] = README.split("\n").flatMap((line: string): string[] => {
    const heading = HEADING.exec(line)?.groups?.["heading"];
    return heading === undefined ? [] : [heading];
});

describe("the full guide", (): void => {
    it.for(HELP_TOPICS)("has the $guideSection section the $label topic names", TEST_OPTIONS, (topic): void => {
        expect.assertions(1);

        expect(HEADINGS).toContain(topic.guideSection);
    });

    it("has the sections in the topics' order", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        const positions = HELP_TOPICS.map((topic: HelpTopic): number => HEADINGS.indexOf(topic.guideSection));

        expect(positions).toStrictEqual([...positions].sort((first: number, second: number): number => first - second));
    });
});
