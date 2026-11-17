/** A CSV cell: text, a number, a flag, or empty. */
export type CsvValue = string | number | boolean | null;

/**
 * The characters a spreadsheet takes as the start of a formula. A cell that
 * opens with one is evaluated when the file is opened, so a description of
 * `=HYPERLINK(...)` would become a live link, or worse (CSV injection).
 */
const FORMULA_PREFIXES = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * One CSV cell, RFC 4180 style. Text that a spreadsheet would read as a
 * formula is prefixed with an apostrophe, which spreadsheets show as plain
 * text; only strings are touched, so numbers (negative ones included) stay
 * numbers. The JSON export carries the text exactly.
 */
export function csvCell(value: CsvValue): string {
    if (value === null) return "";
    if (typeof value === "number" || typeof value === "boolean") return String(value);

    const text = value.length > 0 && FORMULA_PREFIXES.has(value[0]!) ? `'${value}` : value;

    return /[",\r\n]/.test(text) || text !== text.trim()
        ? `"${text.replaceAll("\"", "\"\"")}"`
        : text;
}

/**
 * A whole CSV file: a header row, then one row per record, CRLF line endings
 * (RFC 4180), with a UTF-8 byte-order mark in front so that Excel reads
 * non-ASCII names correctly instead of guessing a legacy code page.
 */
export function toCsv(header: string[], rows: CsvValue[][]): string {
    const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
    return `\uFEFF${lines.join("\r\n")}\r\n`;
}
