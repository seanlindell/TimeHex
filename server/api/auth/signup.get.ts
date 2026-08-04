// Public capability check for signed-out clients. The POST remains the
// authoritative gate; this endpoint lets native clients avoid presenting an
// account-creation form when self-serve signup is disabled.
export default defineEventHandler(() => ({
	Enabled: process.env.SIGNUPS_ENABLED === "true",
}));
