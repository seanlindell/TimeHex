-- Sample data for a freshly created database, so an agent (or a human) working
-- against a scratch database has something to look at beyond an empty account.
-- See CLAUDE.md, "Testing and local environments".
--
-- Run this through `pnpm db:seed`, never directly. The wrapper resolves the
-- target user, refuses to guess when the choice is ambiguous, and supplies both
-- settings this file reads:
--
--   timehex.seed_user_id  the account every row below belongs to
--   timehex.seed_days     how many days of history to generate, ending today
--
-- What this file deliberately does NOT write: `day_records` and
-- `day_record_goal_instances`. Those are a derived cache, and
-- `DayRecordService.getDayRecord` recomputes a day whose cached percentage is
-- missing, so leaving them empty is self-healing. Writing them by hand would
-- bake in percentages the app never calculated and hide real regressions in the
-- percentage math.
--
-- It does, however, *delete* them — see the bottom of this file. "Missing"
-- means no row at all: a row holding 0.00 reads back as the number zero, which
-- is not null, so `getDayRecord` serves it from cache instead of recomputing.
--
-- It also skips `settings` and `dashboard_widgets`: signup already creates both
-- (`UserService.createUser`), so the account this runs against has them.

-- Share DayRecordRepository.lockUserCache through commit so a report cannot
-- publish a pre-seed percentage after the final cache clear.
SELECT pg_advisory_xact_lock(1145133394, current_setting('timehex.seed_user_id')::int);

-- Seeding twice would double every entry and leave two identically-coded goals
-- competing for the same buckets, which is worse than failing. Tags and goals
-- count as well as buckets: the statements below find the rows they just made
-- by code, so a tag or goal the account already has under one of those codes
-- would get duplicate entry tags, or the seeded buckets, ranges and periods
-- (#289).
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM time_buckets WHERE user_id = current_setting('timehex.seed_user_id')::int)
		OR EXISTS (SELECT 1 FROM tags WHERE user_id = current_setting('timehex.seed_user_id')::int)
		OR EXISTS (SELECT 1 FROM time_goals WHERE user_id = current_setting('timehex.seed_user_id')::int)
	THEN
		RAISE EXCEPTION
			'User % already has buckets, tags or goals. Seed a freshly created account instead.',
			current_setting('timehex.seed_user_id');
	END IF;

	-- Everything below dates its rows against the account's own timezone, read
	-- from `settings`. Signup always writes that row, so its absence means the
	-- account was made some other way — worth stopping for, because without this
	-- check the entry and goal-period inserts would simply match nothing and
	-- leave a half-seeded account behind with no error.
	IF NOT EXISTS (
		SELECT 1
		FROM settings
		JOIN time_zones ON time_zones.id = settings.timezone_id
		WHERE settings.user_id = current_setting('timehex.seed_user_id')::int
	) THEN
		RAISE EXCEPTION
			'User % has no settings row with a valid timezone; cannot place entries on a calendar.',
			current_setting('timehex.seed_user_id');
	END IF;
END $$;

-- Buckets. `code` is what every later statement joins on, so these values are
-- load-bearing within this file.
INSERT INTO time_buckets (name, code, color, user_id, deleted)
SELECT b.name, b.code, b.color, current_setting('timehex.seed_user_id')::int, false
FROM (VALUES
	('Work', 'WRK', '#2563eb'),
	('Exercise', 'EXR', '#16a34a'),
	('Reading', 'RDG', '#9333ea'),
	('Chores', 'CHR', '#ca8a04'),
	('Social', 'SOC', '#db2777'),
	('Downtime', 'DWN', '#64748b')
) AS b(name, code, color);

INSERT INTO tags (name, code, color, user_id)
SELECT t.name, t.code, t.color, current_setting('timehex.seed_user_id')::int
FROM (VALUES
	('Deep Work', 'DEEP', '#0f766e'),
	('Meetings', 'MTG', '#b91c1c'),
	('Personal', 'PERS', '#7c3aed'),
	('Errands', 'ERR', '#c2410c')
) AS t(name, code, color);

-- Entries: one pass over `timehex.seed_days` days, laying down the same daily
-- pattern on each. Times are built as naive local timestamps in the account's
-- own zone and only then converted to the epoch seconds the column stores, so
-- the entries land on the local-day boundaries the calendar draws rather than
-- drifting by the UTC offset.
INSERT INTO time_entries (time_bucket_id, user_id, start_time, end_time, description)
SELECT
	bucket.id,
	ctx.user_id,
	extract(epoch FROM (slot.local_start AT TIME ZONE ctx.zone))::bigint,
	extract(epoch FROM (slot.local_end AT TIME ZONE ctx.zone))::bigint,
	slot.description
FROM (
	SELECT
		current_setting('timehex.seed_user_id')::int AS user_id,
		current_setting('timehex.seed_days')::int AS days,
		zone.name AS zone
	FROM settings
	JOIN time_zones zone ON zone.id = settings.timezone_id
	WHERE settings.user_id = current_setting('timehex.seed_user_id')::int
) AS ctx
CROSS JOIN LATERAL generate_series(0, ctx.days - 1) AS series(offset_days)
CROSS JOIN LATERAL (
	SELECT date_trunc('day', now() AT TIME ZONE ctx.zone) - make_interval(days => series.offset_days) AS local_day
) AS cal
CROSS JOIN LATERAL (
	SELECT
		pattern.code,
		pattern.description,
		pattern.weekdays_only,
		cal.local_day + make_interval(mins => pattern.start_minute) AS local_start,
		cal.local_day + make_interval(mins => pattern.start_minute + pattern.length_minutes + adjustment.minutes) AS local_end
	FROM (VALUES
		('EXR', 7 * 60, 45, 'Morning run', false),
		('WRK', 9 * 60, 150, 'Focus block', true),
		('WRK', 13 * 60, 90, 'Standup and review', true),
		('CHR', 17 * 60, 40, 'Errands', false),
		('SOC', 18 * 60 + 30, 60, 'Dinner with friends', false),
		('RDG', 20 * 60, 45, 'Reading', false),
		('DWN', 21 * 60, 75, 'Wind down', false)
	) AS pattern(code, start_minute, length_minutes, description, weekdays_only)
	-- Left alone, the pattern above meets every goal exactly and every day
	-- computes to 100%, which is the least useful fixture possible: it exercises
	-- one branch of the percentage math and paints one colour on the calendar.
	-- These adjustments push some days under a minimum and others over a
	-- maximum, on different cycles so the two do not always coincide.
	CROSS JOIN LATERAL (
		SELECT CASE
			-- Both work slots shrink, taking the day to three hours against a
			-- four-hour minimum.
			WHEN pattern.code = 'WRK' AND series.offset_days % 3 = 1 THEN -30
			-- Downtime runs well past its ninety-minute ceiling.
			WHEN pattern.code = 'DWN' AND series.offset_days % 3 = 2 THEN 75
			ELSE 0
		END AS minutes
	) AS adjustment
) AS slot
JOIN time_buckets bucket
	ON bucket.user_id = ctx.user_id
	AND bucket.code = slot.code
-- Weekday-only slots stay off Saturdays and Sundays, so the week has a shape and
-- the weekday/weekend goal ranges below have something to distinguish.
WHERE (NOT slot.weekdays_only OR extract(isodow FROM cal.local_day) < 6)
	-- Every fourth day has no exercise at all, so the "nothing logged against
	-- this goal" case appears too, not just "logged too little".
	AND NOT (slot.code = 'EXR' AND series.offset_days % 4 = 3)
	-- Today is partial: an entry that has not finished yet would be logged time
	-- from the future, which no real account can contain.
	AND (slot.local_end AT TIME ZONE ctx.zone) <= now();

-- Tag a subset of the entries, so tag filtering and the entry query page have
-- something to filter on. Untagged entries are left untagged on purpose.
INSERT INTO entry_tags (entry_id, tag_id)
SELECT entry.id, tag.id
FROM time_entries entry
JOIN time_buckets bucket ON bucket.id = entry.time_bucket_id
JOIN tags tag
	ON tag.user_id = entry.user_id
	AND tag.code = CASE bucket.code
		WHEN 'WRK' THEN 'DEEP'
		WHEN 'SOC' THEN 'PERS'
		WHEN 'CHR' THEN 'ERR'
	END
WHERE entry.user_id = current_setting('timehex.seed_user_id')::int
	AND bucket.code IN ('WRK', 'SOC', 'CHR');

-- Goals. Each one is four coordinated inserts — the goal, its buckets, its
-- ranges and its period — and the percentage math needs all four. The period is
-- what makes a goal active: `end_time` NULL means "still running".
INSERT INTO time_goals (name, code, color, user_id, favorite, weight)
SELECT g.name, g.code, g.color, current_setting('timehex.seed_user_id')::int, g.favorite, g.weight::decimal
FROM (VALUES
	('Deep Work', 'GWRK', '#2563eb', true, '2'),
	('Move Daily', 'GEXR', '#16a34a', true, '1'),
	('Limit Downtime', 'GDWN', '#64748b', false, '1')
) AS g(name, code, color, favorite, weight);

INSERT INTO time_goal_buckets (time_goal_id, time_bucket_id)
SELECT goal.id, bucket.id
FROM (VALUES
	('GWRK', 'WRK'),
	('GEXR', 'EXR'),
	('GDWN', 'DWN')
) AS pairing(goal_code, bucket_code)
JOIN time_goals goal
	ON goal.user_id = current_setting('timehex.seed_user_id')::int
	AND goal.code = pairing.goal_code
JOIN time_buckets bucket
	ON bucket.user_id = current_setting('timehex.seed_user_id')::int
	AND bucket.code = pairing.bucket_code;

-- Minimums and maximums are durations in seconds, the same unit the entry
-- columns are in, because the percentage math compares them directly.
INSERT INTO time_goal_ranges (time_goal_id, minimum, maximum, time_type)
SELECT goal.id, r.minimum, r.maximum, r.time_type::goal_time_type
FROM (VALUES
	-- Four hours of work on weekdays; nothing expected at the weekend.
	('GWRK', 4 * 60 * 60, NULL::bigint, 'weekdays'),
	('GEXR', 30 * 60, NULL::bigint, 'all_days'),
	-- A ceiling rather than a floor, so at least one goal exercises the
	-- over-maximum branch of the percentage calculation.
	('GDWN', NULL::bigint, 90 * 60, 'all_days')
) AS r(goal_code, minimum, maximum, time_type)
JOIN time_goals goal
	ON goal.user_id = current_setting('timehex.seed_user_id')::int
	AND goal.code = r.goal_code;

-- One open period per goal, starting just before the seeded history so every
-- generated day falls inside it.
INSERT INTO time_goal_periods (time_goal_id, user_id, start_time, end_time)
SELECT
	goal.id,
	ctx.user_id,
	extract(epoch FROM (
		(date_trunc('day', now() AT TIME ZONE ctx.zone) - make_interval(days => ctx.days)) AT TIME ZONE ctx.zone
	))::bigint,
	NULL
FROM (
	SELECT
		current_setting('timehex.seed_user_id')::int AS user_id,
		current_setting('timehex.seed_days')::int AS days,
		zone.name AS zone
	FROM settings
	JOIN time_zones zone ON zone.id = settings.timezone_id
	WHERE settings.user_id = current_setting('timehex.seed_user_id')::int
) AS ctx
JOIN time_goals goal ON goal.user_id = ctx.user_id;

-- Drop any day-record cache the account has already accumulated. A brand new
-- account is not necessarily a blank one here: simply opening the month report
-- between signing up and running this makes `DayRecordService` write a 0.00 row
-- for every past day on screen. Those rows are not "missing", so `getDayRecord`
-- would keep serving 0% from cache and none of the history below would ever
-- show up. Deleting them puts the account back on the recompute path.
--
-- Children first — `day_record_goal_instances` references `day_records`.
DELETE FROM day_record_goal_instances
WHERE day_record_id IN (
	SELECT id FROM day_records WHERE user_id = current_setting('timehex.seed_user_id')::int
);

DELETE FROM day_records WHERE user_id = current_setting('timehex.seed_user_id')::int;
