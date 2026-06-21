-- Backfill the default "Time Activity Today" widget for every existing user that
-- has no dashboard widgets yet. This replaces the previous lazy default (which
-- re-added the widget whenever a dashboard was empty), so a user who clears their
-- dashboard now keeps it empty. New users are seeded at account creation instead.
INSERT INTO "dashboard_widgets" ("user_id", "widget_type", "position", "config")
SELECT "users"."id", 'time-activity-today', 0, NULL
FROM "users"
WHERE NOT EXISTS (
	SELECT 1 FROM "dashboard_widgets" WHERE "dashboard_widgets"."user_id" = "users"."id"
);
