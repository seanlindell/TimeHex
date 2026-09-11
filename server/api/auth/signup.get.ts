// Public capability check for signed-out clients. The POST remains the
// authoritative gate; this endpoint lets native clients avoid presenting an
// account-creation form when self-serve signup is disabled.
export default defineEventHandler(async (event) => ({
	Enabled: await areSignupsOpen(event),
}));
