-- `time_zones.name` is how the app resolves a zone (`getTimezoneByName`), so
-- duplicates would make the lookup ambiguous and the settings picker repeat
-- itself. This makes that structural rather than something the seed has to be
-- careful about; it runs after 0010, which is why that migration still takes an
-- advisory lock to cover the window before this constraint exists.
--
-- Guarded so that two instances booting at once — both applying 0010 and 0011
-- in their own transaction — don't fail the second one on a constraint the
-- first already added.
DO $$ BEGIN
 ALTER TABLE "time_zones" ADD CONSTRAINT "time_zones_name_unique" UNIQUE("name");
EXCEPTION
 WHEN duplicate_table THEN null;
 WHEN duplicate_object THEN null;
END $$;
