import { Ajv } from "ajv";
import type { JSONSchemaType } from "ajv";
import { MAX_SLOT, FREQUENCIES, POST_TIME } from "../domain/threadConfig.js";
import type { ThreadConfig } from "../domain/threadConfig.js";
import { checkDecodedConfigs } from "../domain/threadConfigChecks.js";
import type { ThreadConfigsCheck, SchemaCheck } from "../domain/threadConfigChecks.js";

const threadConfigsSchema: JSONSchemaType<ThreadConfig[]> = {
    type: "array",
    items: {
        type: "object",
        properties: {
            name: { type: "string" },
            enabled: { type: "boolean" },
            ended: { type: "boolean", nullable: true },
            sunset: { type: "boolean", nullable: true },
            title: { type: "string" },
            monthly: { type: "string", nullable: true },
            frequency: { type: "string", enum: [...FREQUENCIES], nullable: true },
            postTime: { type: "string", pattern: POST_TIME.source, nullable: true },
            // Its range is checked by checkOneOffLimits, which words it for the forms and imports alike.
            ageLimit: { type: "integer", nullable: true },
            sticky: { type: "boolean", nullable: true },
            slot: { type: "integer", minimum: 1, maximum: MAX_SLOT, nullable: true },
            maxComments: { type: "integer", minimum: 1, nullable: true },
            body: { type: "string" },
            endNote: { type: "string", nullable: true },
            finalNote: { type: "string", nullable: true },
            lockOnRefresh: { type: "boolean", nullable: true },
        },
        required: ["name", "enabled", "title", "body"],
        additionalProperties: false,
    },
};

const ajv = new Ajv();
const matchesSchema = ajv.compile(threadConfigsSchema);

/** Checks only the shape of a list of thread configs, as stored or as parsed from the config page. */
export function checkThreadConfigSchema(values: unknown): SchemaCheck {
    if (!matchesSchema(values)) {
        return { kind: "invalid", errors: ajv.errorsText(matchesSchema.errors) };
    }

    return { kind: "valid", configs: values };
}

export function checkThreadConfigs(values: readonly unknown[]): ThreadConfigsCheck {
    return checkDecodedConfigs(checkThreadConfigSchema(values));
}
