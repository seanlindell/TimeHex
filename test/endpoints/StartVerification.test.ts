import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeRequest = vi.fn();
const isEmailDeliveryConfigured = vi.fn();

vi.mock("~/utils/authorizeRequest", () => ({
	default: authorizeRequest,
}));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("isEmailDeliveryConfigured", isEmailDeliveryConfigured);
vi.stubGlobal("getClientIp", () => "203.0.113.9");

const startVerificationHandler = (await import("~~/server/api/email/startVerification.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string; ResponseObject: string | null }>;

describe("POST /api/email/startVerification", () => {
	let services: Record<string, unknown>;
	let consume: ReturnType<typeof vi.fn>;
	let getUserById: ReturnType<typeof vi.fn>;
	let sendVerificationEmail: ReturnType<typeof vi.fn>;

	const event = () => ({
		context: { container: { resolve: (name: string) => services[name] } },
	});

	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7, email: "sean@example.com", emailVerified: false });
		isEmailDeliveryConfigured.mockReturnValue(true);
		consume = vi.fn().mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
		getUserById = vi.fn().mockResolvedValue({ Id: 7, Email: "sean@example.com", EmailVerified: false });
		sendVerificationEmail = vi.fn().mockResolvedValue(true);
		services = {
			rateLimitService: { consume },
			userService: { getUserById },
			emailService: { sendVerificationEmail },
		};
	});

	it("refuses to send a verification email when the account is already verified (ACC-10)", async () => {
		getUserById.mockResolvedValue({ Id: 7, Email: "sean@example.com", EmailVerified: true });

		const result = await startVerificationHandler(event());

		expect(result).toEqual({
			Success: false,
			Message: "Email already verified",
			ResponseObject: "Your email address is already verified.",
		});
		expect(sendVerificationEmail).not.toHaveBeenCalled();
	});

	it("sends a verification email for an unverified account", async () => {
		const result = await startVerificationHandler(event());

		expect(result).toEqual({
			Success: true,
			Message: "Verification email sent",
			ResponseObject: null,
		});
		expect(sendVerificationEmail).toHaveBeenCalledWith(7, "sean@example.com");
	});
});
