import { describe, expect, it } from "vitest";
import {
    findTopic,
    FULL_GUIDE,
    FULL_GUIDE_URL,
    GETTING_STARTED,
    HELP_TOPICS,
    MAX_TOPIC_LENGTH,
    topicText,
} from "./helpTopics.js";
import type { HelpTopic } from "./helpTopics.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(topicText, (): void => {
    it("ends a topic with the README section the full guide says more in", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(topicText(GETTING_STARTED).split("\n\n").at(-1)).toBe("More in the full guide: Getting started.");
    });

    it.for(HELP_TOPICS)("keeps $label short enough to read in full on a phone", TEST_OPTIONS, (topic): void => {
        expect.assertions(1);

        expect(topicText(topic).length).toBeLessThanOrEqual(MAX_TOPIC_LENGTH);
    });
});

describe(findTopic, (): void => {
    it.for(HELP_TOPICS)("finds $label by its id", TEST_OPTIONS, (topic: HelpTopic): void => {
        expect.assertions(1);

        expect(findTopic(topic.id)).toBe(topic);
    });

    it.for<readonly [string, string | undefined]>([
        ["the full guide, which is not a topic", "full-guide"],
        ["an id no topic has", "nonsense"],
        ["no id", undefined],
    ])("finds nothing for %s", TEST_OPTIONS, ([, id]): void => {
        expect.assertions(1);

        expect(findTopic(id)).toBeUndefined();
    });
});

describe("the help topics", (): void => {
    it("follow the README's order, each with its own id and label", TEST_OPTIONS, (): void => {
        expect.assertions(2);

        const ids = HELP_TOPICS.map((topic: HelpTopic): string => topic.id);
        const labels = HELP_TOPICS.map((topic: HelpTopic): string => topic.label);

        expect(ids).toStrictEqual([
            "getting-started",
            "rotation",
            "managing-threads",
            "settings",
            "text",
            "pausing",
            "lifecycle",
            "importing",
            "status",
            "pins",
            "alerts",
        ]);
        expect(new Set([...labels, FULL_GUIDE.label]).size).toBe(labels.length + 1);
    });

    it("send the full guide to the app's directory page only", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(FULL_GUIDE_URL).toBe("https://developers.reddit.com/apps/ukpol-megabot");
    });
});
