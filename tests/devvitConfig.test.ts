import { readFileSync } from "node:fs";
import type { UiResponse } from "@devvit/web/shared";
import { describe, expect, it, vi } from "vitest";
import type { DevvitContext } from "../src/composition/ports.js";
import { BACKUP_JOB_NAME } from "../src/configuration/adapters/schedulerBackupJobs.js";
import { REFRESH_CHECK_JOB_NAME, REFRESH_JOB_NAME } from "../src/rotation/adapters/schedulerRefreshJobs.js";
import { createApp } from "../src/server/app.js";
import type {
    onAppInstall,
    onAppUpgrade,
    onBackupJob,
    onCommentCreate,
    onCommentDelete,
    onPostDelete,
    onRefreshCheck,
    onRefreshJob,
} from "../src/server/triggers.js";
import type * as Triggers from "../src/server/triggers.js";
import type { onHelpForm, onHelpMenu } from "../src/ui/help/help.js";
import type * as Help from "../src/ui/help/help.js";
import { HELP_FORM_NAME } from "../src/ui/help/helpForm.js";
import { PIN_FORM_NAME } from "../src/ui/pins/pinForm.js";
import type { onPinForm, onPinMenu } from "../src/ui/pins/pinToSlot.js";
import type * as PinToSlot from "../src/ui/pins/pinToSlot.js";
import type { onStatusForm, onStatusMenu } from "../src/ui/status/status.js";
import type * as Status from "../src/ui/status/status.js";
import { STATUS_FORM_NAME } from "../src/ui/status/statusForm.js";
import type * as AddThread from "../src/ui/threads/creation/addThread.js";
import type { onAddForm } from "../src/ui/threads/creation/addThread.js";
import type * as EditLivePostText from "../src/ui/threads/editing/editLivePostText.js";
import type { onLivePostTextForm } from "../src/ui/threads/editing/editLivePostText.js";
import type * as EditTexts from "../src/ui/threads/editing/editTexts.js";
import type { onTextForm } from "../src/ui/threads/editing/editTexts.js";
import type * as EditThread from "../src/ui/threads/editing/editThread.js";
import type { onThreadForm } from "../src/ui/threads/editing/editThread.js";
import { THREAD_FORM_NAMES } from "../src/ui/threads/fields/threadFields.js";
import type * as ImportThreads from "../src/ui/threads/imports/importThreads.js";
import type { onImportForm, onImportSummaryForm } from "../src/ui/threads/imports/importThreads.js";
import type * as DeleteThread from "../src/ui/threads/lifecycle/deleteThread.js";
import type { onDeleteForm } from "../src/ui/threads/lifecycle/deleteThread.js";
import type { onThreadsForm, onThreadsMenu } from "../src/ui/threads/threads.js";
import type * as Threads from "../src/ui/threads/threads.js";
import { createFakeDevvitContext } from "./support/fakeDevvitContext.js";

vi.mock(import("../src/server/triggers.js"), (): Partial<typeof Triggers> => ({
    onAppInstall: vi.fn<typeof onAppInstall>(),
    onAppUpgrade: vi.fn<typeof onAppUpgrade>(),
    onBackupJob: vi.fn<typeof onBackupJob>(),
    onCommentCreate: vi.fn<typeof onCommentCreate>(),
    onCommentDelete: vi.fn<typeof onCommentDelete>(),
    onPostDelete: vi.fn<typeof onPostDelete>(),
    onRefreshCheck: vi.fn<typeof onRefreshCheck>(),
    onRefreshJob: vi.fn<typeof onRefreshJob>(),
}));

vi.mock(import("../src/ui/pins/pinToSlot.js"), (): Partial<typeof PinToSlot> => ({
    onPinForm: vi.fn<typeof onPinForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
    onPinMenu: vi.fn<typeof onPinMenu>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/help/help.js"), (): Partial<typeof Help> => ({
    onHelpForm: vi.fn<typeof onHelpForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
    onHelpMenu: vi.fn<typeof onHelpMenu>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/status/status.js"), (): Partial<typeof Status> => ({
    onStatusForm: vi.fn<typeof onStatusForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
    onStatusMenu: vi.fn<typeof onStatusMenu>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/threads.js"), (): Partial<typeof Threads> => ({
    onThreadsForm: vi.fn<typeof onThreadsForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
    onThreadsMenu: vi.fn<typeof onThreadsMenu>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/editing/editThread.js"), (): Partial<typeof EditThread> => ({
    onThreadForm: vi.fn<typeof onThreadForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/editing/editTexts.js"), (): Partial<typeof EditTexts> => ({
    onTextForm: vi.fn<typeof onTextForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/editing/editLivePostText.js"), (): Partial<typeof EditLivePostText> => ({
    onLivePostTextForm: vi.fn<typeof onLivePostTextForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/lifecycle/deleteThread.js"), (): Partial<typeof DeleteThread> => ({
    onDeleteForm: vi.fn<typeof onDeleteForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/creation/addThread.js"), (): Partial<typeof AddThread> => ({
    onAddForm: vi.fn<typeof onAddForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

vi.mock(import("../src/ui/threads/imports/importThreads.js"), (): Partial<typeof ImportThreads> => ({
    onImportForm: vi.fn<typeof onImportForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
    onImportSummaryForm: vi.fn<typeof onImportSummaryForm>(async (): Promise<UiResponse> => await Promise.resolve({})),
}));

// Unit tests run in milliseconds; a second is far beyond any legitimate run.
const TEST_OPTIONS = { timeout: 1000 };

const DEVVIT_CONFIG: unknown = JSON.parse(readFileSync(new URL("../devvit.json", import.meta.url), "utf8"));

// devvit.json in full. Any change to it, a widened permission above all, fails here until this is changed to match.
const EXPECTED_CONFIG = {
    $schema: "https://developers.reddit.com/schema/config-file.v1.json",
    name: "ukpol-megabot",
    server: { dir: "dist/server", entry: "index.cjs" },
    triggers: {
        onCommentCreate: "/internal/triggers/comment-create",
        onCommentDelete: "/internal/triggers/comment-delete",
        onPostDelete: "/internal/triggers/post-delete",
        onAppInstall: "/internal/triggers/app-install",
        onAppUpgrade: "/internal/triggers/app-upgrade",
    },
    // Keyed by the job names the app schedules, so devvit.json and the scheduler adapter cannot drift apart.
    scheduler: {
        tasks: {
            [REFRESH_JOB_NAME]: "/internal/jobs/refresh",
            [REFRESH_CHECK_JOB_NAME]: "/internal/jobs/refresh-check",
            [BACKUP_JOB_NAME]: "/internal/jobs/backup-page",
        },
    },
    menu: {
        items: [
            {
                label: "Sticky Manager status",
                description: "Managed threads, refreshes and the backup",
                forUserType: "moderator",
                location: "subreddit",
                endpoint: "/internal/menu/status",
            },
            {
                label: "Sticky Manager threads",
                description: "Edit, add and import managed threads",
                forUserType: "moderator",
                location: "subreddit",
                endpoint: "/internal/menu/threads",
            },
            {
                label: "Sticky Manager help",
                description: "How Sticky Manager works, topic by topic",
                forUserType: "moderator",
                location: "subreddit",
                endpoint: "/internal/menu/help",
            },
            {
                label: "Pin to slot",
                description: "Pin this post into a chosen highlight slot",
                forUserType: "moderator",
                location: "post",
                endpoint: "/internal/menu/pin",
            },
        ],
    },
    // Keyed by the names the forms are shown under, so devvit.json and the forms cannot drift apart.
    forms: {
        [STATUS_FORM_NAME]: "/internal/forms/status",
        [PIN_FORM_NAME]: "/internal/forms/pin",
        [HELP_FORM_NAME]: "/internal/forms/help",
        [THREAD_FORM_NAMES.threads]: "/internal/forms/threads",
        [THREAD_FORM_NAMES.thread]: "/internal/forms/thread",
        [THREAD_FORM_NAMES.text]: "/internal/forms/thread-text",
        [THREAD_FORM_NAMES.livePostText]: "/internal/forms/live-post-text",
        [THREAD_FORM_NAMES.delete]: "/internal/forms/delete-thread",
        [THREAD_FORM_NAMES.endNow]: "/internal/forms/end-now",
        [THREAD_FORM_NAMES.rotateNow]: "/internal/forms/rotate-now",
        [THREAD_FORM_NAMES.add]: "/internal/forms/add-thread",
        [THREAD_FORM_NAMES.import]: "/internal/forms/import",
        [THREAD_FORM_NAMES.importSummary]: "/internal/forms/import-summary",
    },
    permissions: { http: { enable: false }, redis: true, reddit: { enable: true, scope: "user" } },
    scripts: { build: "vite build", dev: "vite build --watch" },
    dev: { subreddit: "ukpol_megabot_dev" },
};

const DECLARED_ENDPOINTS = [
    ...Object.values(EXPECTED_CONFIG.triggers),
    ...Object.values(EXPECTED_CONFIG.scheduler.tasks),
    ...EXPECTED_CONFIG.menu.items.map((item: Readonly<{ endpoint: string }>): string => item.endpoint),
    ...Object.values(EXPECTED_CONFIG.forms),
];

describe("devvit.json", (): void => {
    it(
        "grants only the permissions the app uses, with no web view, outbound HTTP or outside endpoint",
        TEST_OPTIONS,
        (): void => {
            expect.assertions(1);

            expect(DEVVIT_CONFIG).toStrictEqual(EXPECTED_CONFIG);
        },
    );

    it.for(DECLARED_ENDPOINTS)(
        "declares %s, which the server serves",
        TEST_OPTIONS,
        async (endpoint: string): Promise<void> => {
            expect.assertions(1);

            const { context } = createFakeDevvitContext();
            const response = await createApp((): DevvitContext => context).request(endpoint, {
                method: "POST",
                body: "{}",
            });

            expect(response.status).toBe(200);
        },
    );
});
