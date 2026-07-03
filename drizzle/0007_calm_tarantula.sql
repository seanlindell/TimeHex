CREATE TABLE IF NOT EXISTS "time_goal_overrides" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "time_goal_overrides_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"time_goal_id" integer NOT NULL,
	"date" date NOT NULL,
	"minimum" bigint,
	"maximum" bigint,
	"reason" varchar(255) NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "time_goal_overrides" ADD CONSTRAINT "time_goal_overrides_time_goal_id_time_goals_id_fk" FOREIGN KEY ("time_goal_id") REFERENCES "public"."time_goals"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
ALTER TABLE "day_record_goal_instances" DROP COLUMN IF EXISTS "time_goal_exception";