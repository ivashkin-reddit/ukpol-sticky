import type { ThreadConfig } from "./threadConfig.js";

// A thread config written one way, so equal lists compare equal and a save that changes nothing changes nothing.

/**
 * The pin in one form: a slot with sticky on, unless sticky is turned off beside it (a contradiction the checks
 * refuse); sticky on alone to keep the last live post's slot; neither when not pinned.
 */
function pinFields(sticky: boolean | null | undefined, slot: number | null | undefined): Partial<ThreadConfig> {
    if (slot != null) {
        return { slot, sticky: sticky !== false };
    }

    return sticky === true ? { sticky } : {};
}

/**
 * The thread config in one form, as the forms save it, so equal lists compare equal: unset fields are left out (a key
 * left empty in YAML reads as null, and an empty text is no text), a lock, sunset or ending left off is none, and the
 * pin is written one way.
 */
export function withoutUnset(config: ThreadConfig): ThreadConfig {
    const { monthly, frequency, postTime, ageLimit, sticky, slot, maxComments, endNote, finalNote, ...marked } = config;
    const { lockOnRefresh, sunset, ended, ...required } = marked;
    return {
        ...required,
        ...(ended === true ? { ended } : {}),
        ...(sunset === true ? { sunset } : {}),
        ...(monthly == null ? {} : { monthly }),
        ...(frequency === undefined ? {} : { frequency }),
        ...(postTime == null ? {} : { postTime }),
        ...(ageLimit == null ? {} : { ageLimit }),
        ...pinFields(sticky, slot),
        ...(maxComments == null ? {} : { maxComments }),
        ...(endNote == null || endNote === "" ? {} : { endNote }),
        ...(finalNote == null || finalNote === "" ? {} : { finalNote }),
        ...(lockOnRefresh === true ? { lockOnRefresh } : {}),
    };
}
