import { describe, it, expect } from "vitest";
import { csvCell, toCsv } from "~~/app/utils/server/csv";

describe("csvCell", () => {
	it("writes plain values as they are", () => {
		expect(csvCell("Deep work")).toBe("Deep work");
		expect(csvCell(42)).toBe("42");
		expect(csvCell(-1.5)).toBe("-1.5");
		expect(csvCell(true)).toBe("true");
		expect(csvCell(null)).toBe("");
		expect(csvCell("")).toBe("");
	});

	it("quotes commas, quotes and line breaks, doubling embedded quotes", () => {
		expect(csvCell("a,b")).toBe("\"a,b\"");
		expect(csvCell("say \"hi\"")).toBe("\"say \"\"hi\"\"\"");
		expect(csvCell("line one\nline two")).toBe("\"line one\nline two\"");
		expect(csvCell("cr\r\nlf")).toBe("\"cr\r\nlf\"");
	});

	it("quotes leading and trailing spaces so a reader does not trim them", () => {
		expect(csvCell(" padded ")).toBe("\" padded \"");
	});

	it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])(
		"neutralises the formula prefix in %j",
		(text) => {
			const cell = csvCell(text);
			const unquoted = cell.startsWith("\"") ? cell.slice(1, -1) : cell;
			expect(unquoted).toBe(`'${text}`);
		},
	);

	// #289 (DAT-10): spreadsheets trim leading whitespace and line breaks before
	// they look for a formula, so the guard must look past them too.
	it.each([
		"\n=1+1",
		" =HYPERLINK(\"https://example.com\",\"click\")",
		"  +cmd|' /C calc'!A0",
		"\n@SUM(1+1)",
		"\r\n-2+3",
		"\u0000=1+1",
		"\u00a0=1+1",
		"\u200b=1+1",
		"\t\t@x",
		"\nplain",
	])("neutralises a formula behind leading whitespace or control characters in %j", (text) => {
		const cell = csvCell(text);
		const unquoted = cell.startsWith("\"") ? cell.slice(1, -1).replaceAll("\"\"", "\"") : cell;
		expect(unquoted).toBe(`'${text}`);
	});

	it("leaves text whose first visible character is not a formula prefix alone", () => {
		expect(csvCell("  Deep work")).toBe("\"  Deep work\"");
		expect(csvCell("a=b")).toBe("a=b");
		expect(csvCell("   ")).toBe("\"   \"");
	});

	it("neutralises and quotes a formula that also needs quoting", () => {
		expect(csvCell("=HYPERLINK(\"x\",\"y\")")).toBe("\"'=HYPERLINK(\"\"x\"\",\"\"y\"\")\"");
	});

	it("leaves numbers alone, negative ones included", () => {
		expect(csvCell(-3600)).toBe("-3600");
	});
});

describe("toCsv", () => {
	it("starts with a byte-order mark and ends every row with CRLF", () => {
		expect(toCsv(["id", "name"], [[1, "One"], [2, "Two, too"]])).toBe(
			"\uFEFFid,name\r\n1,One\r\n2,\"Two, too\"\r\n",
		);
	});

	it("writes the header alone when there are no rows", () => {
		expect(toCsv(["id"], [])).toBe("\uFEFFid\r\n");
	});
});
