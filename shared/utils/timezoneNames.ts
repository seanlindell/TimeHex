import timezoneAliases from "~~/ios/TimeHex/Timezone/TimezoneAliases.json";

// Both clients use the same alias table. Intl and Foundation can preserve
// different names for the same timezone.
const aliases = new Map(Object.entries(timezoneAliases).map(([alias, name]) => [alias.toLowerCase(), name]));

export function canonicalTimezoneName(name: string): string {
    return aliases.get(name.toLowerCase()) ?? name;
}

export function sameTimezone(left: string, right: string): boolean {
    return canonicalTimezoneName(left).toLowerCase() === canonicalTimezoneName(right).toLowerCase();
}

// DateTimeFormat also accepts numeric offsets, which aren't IANA names.
export function resolveIANATimezone(name: string): string | null {
    if (!/^[a-z][a-z0-9_+/-]*$/i.test(name)) return null;

    try {
        return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
    } catch {
        return null;
    }
}
