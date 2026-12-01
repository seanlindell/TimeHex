// IANA renames whose previous spellings are still reported by some runtimes.
// Keep both database rows usable, but treat them as the same zone in the
// browser prompt. Intl.resolvedOptions may deliberately preserve either name.
const RENAMED_ZONES = new Map([
    ["America/Buenos_Aires", "America/Argentina/Buenos_Aires"],
    ["America/Catamarca", "America/Argentina/Catamarca"],
    ["America/Cordoba", "America/Argentina/Cordoba"],
    ["America/Godthab", "America/Nuuk"],
    ["America/Indianapolis", "America/Indiana/Indianapolis"],
    ["America/Jujuy", "America/Argentina/Jujuy"],
    ["America/Louisville", "America/Kentucky/Louisville"],
    ["America/Mendoza", "America/Argentina/Mendoza"],
    ["Asia/Calcutta", "Asia/Kolkata"],
    ["Asia/Katmandu", "Asia/Kathmandu"],
    ["Asia/Rangoon", "Asia/Yangon"],
    ["Asia/Saigon", "Asia/Ho_Chi_Minh"],
    ["Atlantic/Faeroe", "Atlantic/Faroe"],
    ["Europe/Kiev", "Europe/Kyiv"],
    ["Pacific/Enderbury", "Pacific/Kanton"],
    ["Etc/UTC", "UTC"],
    ["Etc/GMT", "UTC"],
    ["GMT", "UTC"],
]);

export function canonicalTimezoneName(name: string): string {
    return RENAMED_ZONES.get(name) ?? name;
}
