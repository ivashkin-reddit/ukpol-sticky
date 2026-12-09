import type { Form } from "@devvit/web/shared";
import { HELP_PROMPTS } from "./fieldPrompts.js";
import { FULL_GUIDE, HELP_TOPICS, topicText } from "./helpTopics.js";
import type { HelpTopic } from "./helpTopics.js";
import { choiceField, describe } from "./threadFieldLayouts.js";

// The help form: a choice of topic, and the topic shown read-only below it. Show displays the topic chosen, or
// navigates to the full guide.

/** The help form's name, as devvit.json declares it. */
export const HELP_FORM_NAME = "helpForm";
export const HELP_FIELDS = { topic: "topic", text: "topicText" } as const;

/** The topic's height, in lines: a topic is short enough to read in full on a phone. */
const TOPIC_LINES = 16;

type Option = Readonly<{ label: string; value: string }>;

function topicOptions(): Option[] {
    return [
        ...HELP_TOPICS.map((topic: HelpTopic): Option => ({ label: topic.label, value: topic.id })),
        { label: FULL_GUIDE.label, value: FULL_GUIDE.id },
    ];
}

/** The help form on `topic`, with `notice` after what the form is for. */
export function layOutHelp(topic: HelpTopic, notice: string | undefined): Form {
    const choice = {
        name: HELP_FIELDS.topic,
        label: "Topic",
        options: topicOptions(),
        chosen: topic.id,
        standing: HELP_PROMPTS.topic,
    };
    return {
        title: "Sticky Manager help",
        description: describe(["Choose a topic, then Show.", notice]),
        fields: [
            choiceField(choice, {}),
            {
                type: "paragraph",
                name: HELP_FIELDS.text,
                label: topic.label,
                defaultValue: topicText(topic),
                lineHeight: TOPIC_LINES,
                disabled: true,
            },
        ],
        acceptLabel: "Show",
        cancelLabel: "Close",
    };
}
