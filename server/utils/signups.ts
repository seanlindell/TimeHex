// Whether this instance accepts a new account right now.
//
// `SIGNUPS_ENABLED="true"` opens self-serve signup for good. Without it an
// instance is closed — except while it has no account at all, which is how a
// self-hoster creates the first one on a clean database without any manual
// SQL (#128). Nothing has to be switched off afterwards: creating that first
// account is what closes the door again.
//
// The rule itself lives in UserService. This is the one place that reads the
// environment for it, so every signup path (web form, native clients, Google,
// Apple) agrees. `areSignupsOpen` is the cheap answer for a capability check
// or an early rejection; `UserService.createUser` enforces the same rule
// inside its transaction, under a lock, so it is the one that counts.

import type { H3Event } from "h3";

/** The SIGNUPS_ENABLED switch, as `UserService` expects it. */
export function signupsEnabledByConfig(): boolean {
	return process.env.SIGNUPS_ENABLED === "true";
}

export async function areSignupsOpen(event: H3Event): Promise<boolean> {
	const userService = event.context.container.resolve("userService");

	return await userService.areSignupsOpen(signupsEnabledByConfig());
}
