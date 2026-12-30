// Classify thrown values at reporting boundaries. Even a normal Error can include a post body,
// wiki source or nested request. Keep exception text and arbitrary property values out of the report.
export function failureKind(error: unknown): string {
    if (
        error instanceof Error &&
        "code" in error &&
        typeof error.code === "number" &&
        Number.isSafeInteger(error.code)
    ) {
        return `service error ${String(error.code)}`;
    }
    if (error instanceof TypeError) {
        return "type error";
    }
    if (error instanceof SyntaxError) {
        return "syntax error";
    }
    if (error instanceof RangeError) {
        return "range error";
    }
    return "unexpected failure";
}
