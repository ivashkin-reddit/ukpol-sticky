import type { UiResponse } from "@devvit/web/shared";
import { identityField } from "../../shared/selectFields.js";
import { shownText } from "../../shared/shownText.js";
import { previewText } from "./previewText.js";
import type { StartReview } from "./previewText.js";

export function showPreview(response: UiResponse, data: StartReview, inspect = false): UiResponse {
    const shown = response.showForm;
    if (shown === undefined) {
        return response;
    }
    const { form } = shown;
    return {
        showForm: {
            name: shown.name,
            form: {
                ...form,
                title: inspect ? "Preview changes" : "Review before starting",
                description: inspect
                    ? "Nothing saved. The example assumes the thread runs. Choose Save to apply these settings or cancel to discard."
                    : "Nothing saved. Check the preview, then confirm. Changed settings require a fresh review.",
                fields: [
                    identityField("review", "Review", {
                        label: inspect ? "Preview only" : "Confirm these settings",
                        value: data.token,
                    }),
                    shownText("preview", "What will happen", previewText(data)),
                    ...form.fields,
                ],
                acceptLabel: inspect ? "Continue" : "Confirm and start",
            },
        },
    };
}
