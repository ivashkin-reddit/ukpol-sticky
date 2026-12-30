// What each threads form was opened for: a thread and its fingerprint, a live post, or an import summary. Devvit forms
// have no hidden fields, so each token rides in a disabled one-option select; the handlers read it back as untrusted
// input and check what it names again. A thread's name may be any string, colons included, so it comes last.

/** A fingerprint as `fingerprint` writes one, then a colon and the rest. */
const FINGERPRINTED = /^(?<fingerprint>[\da-f]{16}):(?<rest>[\s\S]+)$/v;
const LIVE_POST = /^(?<postId>t3_[\da-z]+):(?<configName>[\s\S]+)$/v;
/** The fields' fingerprints, 8 hex characters each and dot-separated, possibly none; then a colon and the name. */
const FIELDS_THEN_NAME = /^(?<fields>(?:[\da-f]{8}(?:\.[\da-f]{8})*)?):(?<configName>[\s\S]+)$/v;

/**
 * A thread as its form was opened: the thread's name, its fingerprint then, and a short fingerprint of each field the
 * form shows, in the form's order (none for a form with no fields to merge).
 */
export type ThreadToken = Readonly<{ fingerprint: string; fields: readonly string[]; configName: string }>;

/** A live post as its form was opened: the thread's name, the post's ID, and the fingerprint of its text then. */
export type LivePostToken = Readonly<{ fingerprint: string; postId: string; configName: string }>;

/** An import as summarised: the stored list's fingerprint, the text's fingerprint, and the source chosen. */
export type SummaryToken = Readonly<{ listFingerprint: string; textFingerprint: string; source: string }>;

function readFingerprinted(value: string | undefined): Readonly<{ fingerprint: string; rest: string }> | undefined {
    const groups = FINGERPRINTED.exec(value ?? "")?.groups;
    const fingerprint = groups?.["fingerprint"];
    const rest = groups?.["rest"];
    return fingerprint === undefined || rest === undefined ? undefined : { fingerprint, rest };
}

export function threadToken(fingerprint: string, configName: string, fields: readonly string[] = []): string {
    return `${fingerprint}:${fields.join(".")}:${configName}`;
}

/** The thread a submission names; undefined for a value no form writes. */
export function readThreadToken(value: string | undefined): ThreadToken | undefined {
    const read = readFingerprinted(value);
    const groups = FIELDS_THEN_NAME.exec(read?.rest ?? "")?.groups;
    const fields = groups?.["fields"];
    const configName = groups?.["configName"];
    return read === undefined || fields === undefined || configName === undefined
        ? undefined
        : { fingerprint: read.fingerprint, fields: fields === "" ? [] : fields.split("."), configName };
}

/** End and Delete name the reviewed post. An explicit absence is distinct from an older form with no evidence. */
export type LifecycleToken = Readonly<{ fingerprint: string; configName: string; postId: string | null }>;

export function lifecycleToken(fingerprint: string, configName: string, postId: string | null): string {
    return `post:${postId ?? "none"}:${fingerprint}:${configName}`;
}

export function readLifecycleToken(value: string | undefined): LifecycleToken | undefined {
    const groups = /^post:(?<postId>t3_[\da-z]+|none):(?<thread>[\s\S]+)$/v.exec(value ?? "")?.groups;
    const postId = groups?.["postId"];
    const read = readFingerprinted(groups?.["thread"]);
    return read === undefined || postId === undefined
        ? undefined
        : { fingerprint: read.fingerprint, configName: read.rest, postId: postId === "none" ? null : postId };
}

export function livePostToken(fingerprint: string, postId: string, configName: string): string {
    return `${fingerprint}:${postId}:${configName}`;
}

/** The live post a submission names; undefined for a value no form writes. */
export function readLivePostToken(value: string | undefined): LivePostToken | undefined {
    const read = readFingerprinted(value);
    const groups = LIVE_POST.exec(read?.rest ?? "")?.groups;
    const postId = groups?.["postId"];
    const configName = groups?.["configName"];
    return read === undefined || postId === undefined || configName === undefined
        ? undefined
        : { fingerprint: read.fingerprint, postId, configName };
}

export function summaryToken(listFingerprint: string, textFingerprint: string, source: string): string {
    return `${listFingerprint}:${textFingerprint}:${source}`;
}

/** The summary a submission names; undefined for a value no form writes. */
export function readSummaryToken(value: string | undefined): SummaryToken | undefined {
    const outer = readFingerprinted(value);
    const inner = readFingerprinted(outer?.rest);
    return outer === undefined || inner === undefined
        ? undefined
        : { listFingerprint: outer.fingerprint, textFingerprint: inner.fingerprint, source: inner.rest };
}

type ConfirmationKind = "pause" | "resolve" | "review";
export function confirmationToken(kind: ConfirmationKind, value: string): string {
    return `${kind}:${value}`;
}
export function confirmationValue(raw: string | undefined, kind: ConfirmationKind): string | undefined {
    const prefix = confirmationToken(kind, "");
    if (raw?.startsWith(prefix) !== true) {
        return undefined;
    }
    const value = raw.slice(prefix.length);
    return value !== "" && !value.includes(":") ? value : undefined;
}
export function needsDecision(raw: string | undefined): boolean {
    return confirmationValue(raw, "pause") !== undefined || confirmationValue(raw, "resolve") !== undefined;
}
