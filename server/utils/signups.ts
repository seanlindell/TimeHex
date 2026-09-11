// Whether this instance accepts a new account right now.
//
// `SIGNUPS_ENABLED="true"` opens self-serve signup for good. Without it an
// instance is closed — except while it has no account at all, which is how a
// self-hoster creates the first one on a clean database without any manual
// SQL (#128). The rule itself lives in UserService; this is the one place that
// reads the environment for it, so every signup path (web form, native
// clients, Google, Apple) agrees.
//
// Nothing has to be switched off afterwards: creating that first account is
// what closes the door again. Two people racing for the very first account
// could both get through — the window is the same "first to sign up owns the
// instance" that a fresh instance has anyway, only a few milliseconds wider.

import type { H3Event } from "h3";

export async function areSignupsOpen(event: H3Event): Promise<boolean> {
	const userService = event.context.container.resolve("userService");

	return await userService.areSignupsOpen(process.env.SIGNUPS_ENABLED === "true");
}
