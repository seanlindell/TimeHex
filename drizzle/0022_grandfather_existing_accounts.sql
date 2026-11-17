-- Grandfather every account that exists when this migration runs onto an
-- open-ended complimentary plan (issue #135). The people who used TimeHex
-- before it charged anything are never billed for it, and none of them can be
-- locked out the day billing ships.
--
-- It runs once per deployment, on the boot that first sees it, so on the
-- hosted instance it covers every account that exists at that deploy. Accounts
-- created between this deploy and the day checkout opens are not covered by
-- it: `pnpm billing:comp grandfather` repeats the same grant for everyone who
-- has no open-ended comp yet, and is the launch-day step that closes that gap.
--
-- On a self-hosted instance billing is off and every account is entitled
-- anyway, so the comp changes nothing there; it only matters should the
-- instance ever turn billing on, when its existing accounts are grandfathered
-- too. A fresh database has no accounts, and this is a no-op.
--
-- An account that already holds an open-ended comp keeps its own grant date
-- and reason, which also makes the statement safe to replay.
UPDATE "users"
SET
	"complimentary_since" = (EXTRACT(EPOCH FROM now()) * 1000)::bigint,
	"complimentary_until" = NULL,
	"complimentary_reason" = 'Existing account at billing launch'
WHERE "complimentary_since" IS NULL OR "complimentary_until" IS NOT NULL;
