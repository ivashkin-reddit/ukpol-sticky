import { vi } from "vitest";
import { configurationPorts, rotationPorts } from "../../src/composition.js";
import type { DevvitContext } from "../../src/composition.js";
import type { ThreadConfig } from "../../src/configuration/index.js";
import type { Caller, Moderator } from "../../src/moderators.js";
import type { Posts } from "../../src/rotation/index.js";
import { freezeTime } from "./fakeClock.js";
import { createFakeConfigurationPorts } from "./fakeConfigurationPorts.js";
import type { FakeConfigurationOptions, FakeConfigurationPorts } from "./fakeConfigurationPorts.js";
import { createFakeDevvitContext, listingOf } from "./fakeDevvitContext.js";
import { createFakePost, findingPostsById } from "./fakePosts.js";
import type { FakePost } from "./fakePosts.js";
import { createFakeRotationPorts } from "./fakeRotationPorts.js";
import type { FakeRotationPorts } from "./fakeRotationPorts.js";
import type { FieldView } from "./formFields.js";

// A threads request's world, for the threads handlers' tests: who asks, the stored thread configs, and regular-mt's live
// post. A test file using it mocks composition.js's configurationPorts and rotationPorts, which it wires to the fakes.

export const MANAGER: Moderator = { username: "mod_user", permissions: ["posts"] };
export const WIKI_MOD: Moderator = { username: "wiki_mod", permissions: ["wiki"] };
export const LIVE_POST_ID = "t3_live";
export const LIVE_TITLE = "Weekly megathread 15 November";
export const COMMENT_CAP = 500;
const WC_SLOT = 3;
const LIVE_COMMENTS = 312;

/** A running thread, pinned to slot 1, with a live post. */
export const REGULAR_MT: ThreadConfig = {
    name: "regular-mt",
    enabled: true,
    title: "Weekly megathread {{date d MMMM}}",
    frequency: "sundays",
    postTime: "16:00",
    slot: 1,
    sticky: true,
    maxComments: COMMENT_CAP,
    body: "Body",
};

/** A paused thread pinned to slot 3, with no live post. */
export const WC_01: ThreadConfig = { ...REGULAR_MT, name: "wc-01", enabled: false, slot: WC_SLOT, body: "WC body" };

export interface ThreadsWorld {
    readonly context: DevvitContext;
    readonly configuration: FakeConfigurationPorts;
    readonly rotation: FakeRotationPorts;
    /** regular-mt's live post. */
    readonly livePost: FakePost;
}

export type ThreadsWorldOptions = Readonly<{
    /** Who asks; the manager, a moderator with the Posts permission, unless given. */
    caller?: Caller;
    /** The configuration fakes' options; REGULAR_MT and WC_01 are stored unless they say otherwise. */
    configuration?: FakeConfigurationOptions;
    /** regular-mt's live post's text as Reddit holds it. */
    liveBody?: string;
}>;

/** A request's context from `caller`, as Reddit names them and the subreddit's moderator listing has them. */
function contextFrom(caller: Caller): DevvitContext {
    const { context, reddit } = createFakeDevvitContext();
    reddit.getCurrentUsername.mockResolvedValue(
        caller.kind === "moderator" ? caller.moderator.username : caller.username,
    );
    reddit.getModerators.mockReturnValue(listingOf(caller.kind === "moderator" ? [caller.moderator] : []));
    return context;
}

/** Rotation's fakes, finding regular-mt's live post with `getPost`. */
function rotationWith(getPost: Posts["get"]): FakeRotationPorts {
    const rotation = createFakeRotationPorts([REGULAR_MT], {
        get: async (configName: string): Promise<string | undefined> =>
            await Promise.resolve(configName === REGULAR_MT.name ? LIVE_POST_ID : undefined),
    });
    rotation.posts.get.mockImplementation(getPost);
    return rotation;
}

/** A request's context, from the caller, over the fakes the options describe, wired as composition.js's ports. */
export function threadsWorld(options: ThreadsWorldOptions = {}): ThreadsWorld {
    freezeTime("2026-11-15T10:00:00Z");
    const context = contextFrom(options.caller ?? { kind: "moderator", moderator: MANAGER });
    const configuration = createFakeConfigurationPorts({
        storedConfigs: [REGULAR_MT, WC_01],
        ...options.configuration,
    });
    const livePost = createFakePost({
        id: LIVE_POST_ID,
        title: LIVE_TITLE,
        body: options.liveBody ?? "Body",
        createdAt: new Date("2026-11-08T16:00:00Z"),
        numberOfComments: LIVE_COMMENTS,
    });
    const rotation = rotationWith(findingPostsById([livePost.post]));
    vi.mocked(configurationPorts).mockReturnValue(configuration.ports);
    vi.mocked(rotationPorts).mockReturnValue(rotation.ports);
    return { context, configuration, rotation, livePost };
}

/** A UI response, as far as the tests read it. Every response a handler gives is one. */
export type ResponseView = Readonly<{
    showToast?: string | Readonly<{ text: string }>;
    showForm?: Readonly<{ name: string; form: Readonly<{ description?: string; fields: readonly FieldView[] }> }>;
}>;

/** What a response shows: the form's name, description and fields, or the toast. */
export interface Shown {
    readonly form: string | undefined;
    readonly description: string | undefined;
    readonly fields: readonly FieldView[];
    readonly toast: string | undefined;
}

export function shown(response: ResponseView): Shown {
    const toast = response.showToast;
    return {
        form: response.showForm?.name,
        description: response.showForm?.form.description,
        fields: response.showForm?.form.fields ?? [],
        toast: typeof toast === "string" ? toast : toast?.text,
    };
}
