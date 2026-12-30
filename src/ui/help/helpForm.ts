import type { Form } from "@devvit/web/shared";
import { HELP_PROMPTS } from "../shared/fieldPrompts.js";
import { choiceField, describe } from "../shared/selectFields.js";
import { shownText } from "../shared/shownText.js";
import { FULL_GUIDE, HELP_TOPICS, topicText } from "./helpTopics.js";
import type { HelpTopic } from "./helpTopics.js";

// The help form: a choice of topic, and the topic shown read-only below it. Show displays the topic chosen, or
// navigates to the full guide.

/** The help form's name, as devvit.json declares it. */
export const HELP_FORM_NAME = "helpForm";
export const HELP_FIELDS = { topic: "topic", text: "topicText" } as const;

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
        fields: [choiceField(choice, {}), shownText(HELP_FIELDS.text, topic.label, topicText(topic))],
        acceptLabel: "Show",
        cancelLabel: "Close",
    };
}
