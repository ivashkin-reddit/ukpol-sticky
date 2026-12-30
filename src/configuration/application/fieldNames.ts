// Thread config fields in moderators' words, for the change history, the backup page and the forms.

const FIELD_NAMES: Readonly<Record<string, string>> = {
    title: "title",
    frequency: "frequency",
    monthly: "monthly rule",
    postTime: "post time",
    sticky: "pin",
    slot: "pin",
    ageLimit: "age limit",
    maxComments: "comment cap",
    lockOnRefresh: "lock",
    endNote: "end note",
    finalNote: "final note",
    body: "body",
    enabled: "running",
    sunset: "sunset",
    ended: "ended",
};

/** Thread config fields in moderators' words, each once: "title, comment cap". A field not known shows as its name. */
export function describeFields(fields: readonly string[]): string {
    return [...new Set(fields.map((field: string): string => FIELD_NAMES[field] ?? field))].join(", ");
}
