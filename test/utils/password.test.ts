import { describe, expect, it } from "vitest";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordError } from "~~/shared/utils/password";

// #287, SEC-6: one rule for signup, the emailed reset and the in-app change.
describe("passwordError", () => {
	it("accepts eight characters and more", () => {
		expect(PASSWORD_MIN_LENGTH).toBe(8);
		expect(passwordError("12345678")).toBeNull();
		expect(passwordError("correct horse battery staple")).toBeNull();
		expect(passwordError("x".repeat(PASSWORD_MAX_LENGTH))).toBeNull();
	});

	it("refuses fewer than eight characters", () => {
		expect(passwordError("1234567")).toBe("Password must be at least 8 characters");
	});

	it("counts characters as the user sees them, not UTF-16 units", () => {
		// Seven emoji are fourteen UTF-16 units but seven characters.
		expect(passwordError("😀".repeat(7))).toBe("Password must be at least 8 characters");
		expect(passwordError("😀".repeat(8))).toBeNull();
	});

	it("refuses an absurdly long password", () => {
		expect(passwordError("x".repeat(PASSWORD_MAX_LENGTH + 1))).toBe(`Password must be at most ${PASSWORD_MAX_LENGTH} characters`);
	});

	it.each([undefined, null, "", 12345678, ["12345678"], { length: 9 }])("refuses %j as missing", (value) => {
		expect(passwordError(value)).toBe("Password is required");
	});
});
