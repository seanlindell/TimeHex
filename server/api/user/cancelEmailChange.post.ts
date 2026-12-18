import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

/**
 * Withdraw the account's pending email change (#319), from the settings page.
 * Any authorized request may: it only keeps the address the account has.
 */
export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const cancelled = await resolve(event, "settingsService").cancelEmailChange(user.id);

	return new ActionResult<null>(
		true,
		cancelled ? "Email change cancelled" : "There was no pending email change",
		null,
	);
});
