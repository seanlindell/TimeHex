import { describe, expect, it } from "vitest";
import { EMAIL_MAX_LENGTH, JS_TRIM_CHARS, emailError, isValidEmail, normalizeEmail, sameEmail } from "~~/shared/utils/email";

describe("email utilities", () => {
	describe("JS_TRIM_CHARS", () => {
		it("matches JavaScript String.prototype.trim() across all BMP code points", () => {
			let expected = "";
			for (let code = 0; code <= 0xffff; code++) {
				const ch = String.fromCharCode(code);
				if (ch.trim() === "") expected += ch;
			}
			expect(JS_TRIM_CHARS).toBe(expected);
		});
	});
	describe("normalizeEmail", () => {
		it("trims surrounding whitespace and ASCII case-folds consistently with PostgreSQL COLLATE \"C\"", () => {
			expect(normalizeEmail("  Alice@Example.COM \t\n")).toBe("alice@example.com");
			expect(normalizeEmail("  ΟΣ@Example.COM  ")).toBe("ΟΣ@example.com");
		});

		it("returns empty string for non-string inputs", () => {
			expect(normalizeEmail(null)).toBe("");
			expect(normalizeEmail(undefined)).toBe("");
			expect(normalizeEmail(123)).toBe("");
			expect(normalizeEmail(["alice@example.com"])).toBe("");
			expect(normalizeEmail({ email: "alice@example.com" })).toBe("");
		});
	});

	describe("sameEmail", () => {
		it("matches addresses differing only in case or surrounding spaces", () => {
			expect(sameEmail("Alice@Example.com", "  alice@example.com  ")).toBe(true);
			expect(sameEmail("alice@example.com", "bob@example.com")).toBe(false);
		});

		it("never matches non-strings", () => {
			expect(sameEmail(undefined, undefined)).toBe(false);
			expect(sameEmail(null, "")).toBe(false);
			expect(sameEmail(["a@b.com"], "a@b.com")).toBe(false);
		});
	});

	describe("emailError / isValidEmail", () => {
		it.each([
			"alice@example.com",
			"  Alice.Smith+tag@Sub.Example.CO.UK  ",
			"a@b.co",
			"user_1-2@e2e.test",
			"user@xn--d1acufc.xn--p1ai",
			"josé@münchen.de",
			`${"a".repeat(64)}@${"b".repeat(63)}.com`,
		])("accepts valid address %j", (address) => {
			expect(emailError(address)).toBeNull();
			expect(isValidEmail(address)).toBe(true);
		});

		it.each([null, undefined, "", "   ", "\t\r\n"])("requires a non-blank value for %j", (value) => {
			expect(emailError(value)).toBe("Email is required");
			expect(isValidEmail(value)).toBe(false);
		});

		it.each([
			123,
			true,
			["alice@example.com"],
			{ toString: () => "alice@example.com" },
		])("rejects non-string value %j", (value) => {
			expect(emailError(value)).toBe("Enter a valid email address");
			expect(isValidEmail(value)).toBe(false);
		});

		it.each([
			"plainaddress",
			"@example.com",
			"alice@",
			"a@b@example.com",
			"alice@localhost",
			"alice@example.c",
			"alice@127.0.0.1",
			".alice@example.com",
			"alice.@example.com",
			"al..ice@example.com",
			"alice@.example.com",
			"alice@example.com.",
			"alice@example..com",
			"alice@-example.com",
			"alice@example-.com",
			"alice@exam_ple.com",
			"alice smith@example.com",
			"alice@example.com\r\nBcc:evil@example.com",
			"alice\0@example.com",
			"alice<script>@example.com",
			`${"a".repeat(65)}@example.com`,
			`a@${"b".repeat(64)}.com`,
		])("rejects malformed address %j", (address) => {
			expect(emailError(address)).toBe("Enter a valid email address");
			expect(isValidEmail(address)).toBe(false);
		});

		it("enforces the maximum length", () => {
			const maxValid = `${"a".repeat(64)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.co`;
			expect(maxValid.length).toBeLessThanOrEqual(EMAIL_MAX_LENGTH);
			expect(emailError(maxValid)).toBeNull();

			const tooLong = `${"a".repeat(64)}@${"b".repeat(62)}.${"c".repeat(62)}.${"d".repeat(62)}.com`;
			expect(tooLong.length).toBeGreaterThan(EMAIL_MAX_LENGTH);
			expect(emailError(tooLong)).toBe(`Email must be ${EMAIL_MAX_LENGTH} characters or fewer`);
		});
	});
});
