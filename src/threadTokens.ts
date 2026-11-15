// What each threads form was opened for: a thread and its fingerprint, a live post, or an import summary. Devvit forms
// have no hidden fields, so each token rides in a disabled one-option select; the handlers read it back as untrusted
// input and check what it names again. A thread's name may be any string, colons included, so it comes last.

/** A fingerprint as `fingerprint` writes one, then a colon and the rest. */
const FINGERPRINTED = /^(?<fingerprint>[\da-f]{16}):(?<rest>[\s\S]+)$/v;
const LIVE_POST = /^(?<postId>t3_[\da-z]+):(?<configName>[\s\S]+)$/v;

/** A thread as its form was opened: the thread's name, and its fingerprint then. */
export type ThreadToken = Readonly<{ fingerprint: string; configName: string }>;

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

export function threadToken(fingerprint: string, configName: string): string {
    return `${fingerprint}:${configName}`;
}

/** The thread a submission names; undefined for a value no form writes. */
export function readThreadToken(value: string | undefined): ThreadToken | undefined {
    const read = readFingerprinted(value);
    return read === undefined ? undefined : { fingerprint: read.fingerprint, configName: read.rest };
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
