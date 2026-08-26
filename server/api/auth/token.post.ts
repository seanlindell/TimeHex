import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

// Device-token login for native clients (iOS): verifies email + password the
// same way as login.post.ts, but instead of opening a session it mints a
// long-lived, full-permission API key labeled with the device name. The client
// stores the key (e.g. in the Keychain) and sends it as the Authorization
// header; users can revoke it from the API-keys section in settings.
export default defineEventHandler(async (event) => {
	const { email, password, deviceName } = await readBody(event);

	if (!email || !password || !deviceName) {
		return new ActionResult<null>(false, "Email, password, and deviceName are required", null);
	}

	// No CAPTCHA on this endpoint (native clients can't render Turnstile), so
	// throttle credential guessing per source IP and per target email instead.
	// Both are consumed before verification so failed attempts count too.
	const rateLimitService = event.context.container.resolve("rateLimitService");

	const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
	const ipLimit = await rateLimitService.consume("deviceTokenIp", ip);
	if (!ipLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (deviceTokenIp)", null);
	}

	const emailKey = String(email).trim().toLowerCase();
	const emailLimit = await rateLimitService.consume("deviceTokenEmail", emailKey, ip);
	if (!emailLimit.Allowed) {
		return new ActionResult<null>(false, "Rate limit exceeded (deviceTokenEmail)", null);
	}

	const userService = event.context.container.resolve("userService");
	const user = await userService.getUserByEmail(email);

	if (user == null || user.Password == null) {
		return new ActionResult<null>(false, "Invalid credentials", null);
	}

	const validPassword = await verifyPassword(user.Password, password);

	if (!validPassword) {
		return new ActionResult<null>(false, "Invalid credentials", null);
	}

	const apiKeyService = event.context.container.resolve("apiKeyService");
	const newKey = await apiKeyService.createApiKey(user.Id, String(deviceName).trim(), "edit");

	if (newKey == null) {
		return new ActionResult<null>(false, "deviceName must not be empty", null);
	}

	return new ActionResult<NewApiKeyView>(true, "Device token created", newKey);
});
