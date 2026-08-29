/**
 * Whether an error thrown by a write is PostgreSQL's unique-violation
 * (SQLSTATE `23505`). Drivers and Drizzle both wrap the original error, so walk
 * the `cause` chain rather than looking only at the top of it.
 *
 * Repositories use this to turn an expected race — two requests that both
 * passed the same read before either wrote — into a typed error the service can
 * answer honestly, instead of a 500.
 */
export function isUniqueViolation(error: unknown): boolean {
    let current = error;

    while (current != null && typeof current === "object") {
        if ("code" in current && current.code === "23505") {
            return true;
        }

        current = "cause" in current ? current.cause : null;
    }

    return false;
}
