import { describe, expect, it } from "vitest";
import { layOutHelp } from "./helpForm.js";
import { GETTING_STARTED, HELP_TOPICS, topicText } from "./helpTopics.js";
import type { HelpTopic } from "./helpTopics.js";

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

describe(layOutHelp, (): void => {
    it("shows the topic, read-only, below the choice of every topic and the full guide", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(layOutHelp(GETTING_STARTED, undefined)).toStrictEqual({
            title: "Sticky Manager help",
            description: "Choose a topic, then Show.",
            fields: [
                {
                    type: "select",
                    name: "topic",
                    label: "Topic",
                    options: [
                        ...HELP_TOPICS.map((topic: HelpTopic): Readonly<{ label: string; value: string }> => ({
                            label: topic.label,
                            value: topic.id,
                        })),
                        { label: "Open the full guide", value: "full-guide" },
                    ],
                    defaultValue: ["getting-started"],
                    required: true,
                    helpText: "Show opens the topic you choose.",
                },
                {
                    type: "paragraph",
                    name: "topicText",
                    label: "Getting started",
                    defaultValue: topicText(GETTING_STARTED),
                    lineHeight: topicText(GETTING_STARTED).split("\n").length,
                    disabled: true,
                },
            ],
            acceptLabel: "Show",
            cancelLabel: "Close",
        });
    });

    it("says a notice after what the form is for", TEST_OPTIONS, (): void => {
        expect.assertions(1);

        expect(layOutHelp(GETTING_STARTED, "Sticky Manager could not read that form.").description).toBe(
            "Choose a topic, then Show. Sticky Manager could not read that form.",
        );
    });
});
