import { CredentialSupersededError } from "~/utils/server/services/interfaces/IApiKeyService";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { normalizeEmail } from "~~/shared/utils/email";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parseApiKeyName, VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";

defineRouteMeta({
	openAPI: {
		summary: "Trade an email and password for an API key",
		security: [],
		requestBody: {
			required: true,
			content: {
				"application/json": {
					schema: {
						type: "object",
						required: [
							"email",
							"password",
							"deviceName",
						],
						properties: {
							email: {
								type: "string",
							},
							password: {
								type: "string",
							},
							deviceName: {
								type: "string",
								description: "Names the API key",
							},
						},
					},
				},
			},
		},
		responses: {
			200: {
				description: "An ActionResult; check Success.",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"Success",
								"Message",
								"ResponseObject",
							],
							properties: {
								Success: {
									type: "boolean",
								},
								Message: {
									type: "string",
								},
								ResponseObject: {
									type: [
										"object",
										"null",
									],
									oneOf: [
										{
											$ref: "#/components/schemas/NewApiKey",
										},
										{
											type: "null",
										},
									],
								},
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					NewApiKey: {
						type: "object",
						required: [
							"Id",
							"Key",
						],
						properties: {
							Id: {
								type: "integer",
							},
							Key: {
								type: "string",
								description: "Shown this once",
							},
						},
					},
				},
			},
		},
	},
});

// Device-token login for native clients (iOS): verifies email + password the
// same way as login.post.ts, but instead of opening a session it mints a
// long-lived, full-permission API key labeled with the device name. The client
// stores the key (e.g. in the Keychain) and sends it as the Authorization
// header; users can revoke it from the API-keys section in settings.
export default defineEventHandler(async (event) => {
	const body = await readJsonObject(event);
	const { email, password, deviceName } = body ?? {};
	const normalizedEmail = normalizeEmail(email);

	if (typeof email !== "string" || typeof password !== "string" || normalizedEmail.length === 0 || !password || !deviceName) {
		return new ActionResult<null>(false, "Email, password, and deviceName are required", null);
	}

	const validatedDeviceName = parseApiKeyName(deviceName);
	if (validatedDeviceName == null) {
		return new ActionResult<null>(false, `deviceName must contain 1–${VARCHAR_MAX_LENGTH} characters`, null);
	}

	// No CAPTCHA on this endpoint (native clients can't render Turnstile), so
	// throttle credential guessing per source IP and per target email instead.
	// Both are consumed before verification so failed attempts count too.
	const rateLimitService = resolve(event, "rateLimitService");

	const ip = getClientIp(event);
	const ipLimit = await rateLimitService.consume("deviceTokenIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (deviceTokenIp)", null);
	}

	// Per email and address first, so a stranger spending this email's budget
	// from their own address leaves the owner's intact (#286, SEC-13); the
	// looser per-email backstop still bounds guessing spread across addresses.
	const emailIpLimit = await rateLimitService.consume("deviceTokenEmailIp", normalizedEmail, ip);
	if (!emailIpLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (deviceTokenEmailIp)", null);
	}

	const emailLimit = await rateLimitService.consume("deviceTokenEmail", normalizedEmail, ip);
	if (!emailLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (deviceTokenEmail)", null);
	}

	const userService = resolve(event, "userService");
	const user = await userService.getUserByEmail(normalizedEmail);

	// The same password check runs whether or not the account exists, so the
	// response time does not tell the two apart (#286, SEC-8).
	const validPassword = await verifyAccountPassword(user?.Password, password);

	if (user == null || !validPassword) {
		return new ActionResult<null>(false, "Invalid credentials", null);
	}

	const apiKeyService = resolve(event, "apiKeyService");
	// Under the version read with the password: a reset that lands between
	// that read and this insert leaves no key behind (#287).
	let newKey;
	try {
		newKey = await apiKeyService.createApiKey(user.Id, validatedDeviceName, "edit", user.SessionVersion);
	} catch (error) {
		if (error instanceof CredentialSupersededError) {
			return new ActionResult<null>(false, "Invalid credentials", null);
		}
		throw error;
	}

	if (newKey == null) {
		return new ActionResult<null>(false, "deviceName must not be empty", null);
	}

	return new ActionResult<NewApiKeyView>(true, "Device token created", newKey);
});
