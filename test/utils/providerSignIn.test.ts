import { describe, expect, it } from "vitest";
import { unverifiedAccountMessage } from "~~/shared/utils/providerSignIn";

// Shown when a Google or Apple sign-in matches an account whose own email was
// never verified (hackathon security review S2). Whoever reads it controls the
// inbox; the account may be theirs, or someone else's who signed up with it.
describe("unverifiedAccountMessage", () => {
	it("never suggests verifying the address", () => {
		for (const linkable of [true, false]) {
			const message = unverifiedAccountMessage("Google", linkable);
			expect(message).not.toMatch(/verify the address|verify it first/i);
			expect(message).toContain("If you did not create it, do not verify it");
		}
	});

	it("does not assume the account has a password", () => {
		expect(unverifiedAccountMessage("Apple", true)).not.toMatch(/password/i);
		expect(unverifiedAccountMessage("Apple", false)).not.toMatch(/password/i);
	});

	it("points to linking only where web Settings offers it", () => {
		expect(unverifiedAccountMessage("Apple", true)).toContain("link Apple from Settings on the web");
		expect(unverifiedAccountMessage("Apple", false)).not.toContain("Settings");
	});
});
