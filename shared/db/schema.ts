import {
	bigint,
	boolean,
	check,
	integer,
	date,
	jsonb,
	pgEnum,
	pgTable,
	varchar,
	decimal,
	index,
	uniqueIndex,
	text,
	uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { relations } from "drizzle-orm/relations";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { TriggerDefinition } from "../triggers/definition";
import { CLOCK_FORMAT_VALUES } from "../utils/clockFormat";
import { DAY_COMPLETION_STYLE_VALUES } from "../utils/dayCompletionStyle";

export const goalTimeTypeEnum = pgEnum("goal_time_type", [
	"all_days",
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday",
	"weekdays",
	"weekends",
]);

export const entryFillTypeEnum = pgEnum("entry_split_type", [
	"end_time",
	"start_time",
	"split_time",
]);

export const goalPercentageCalculationTypeEnum = pgEnum("percentage_calculation_type", [
	"weight_per_goal",
	"weight_per_minute"
]);

export const apiKeyPermissionEnum = pgEnum("api_key_permission", ["read_only", "edit"]);

export const dayCompletionStyleEnum = pgEnum("day_completion_style", DAY_COMPLETION_STYLE_VALUES);

export const clockFormatEnum = pgEnum("clock_format", CLOCK_FORMAT_VALUES);

// What a rate-limit key identifies, so a violation row can be grouped without
// re-deriving it from the action name.
export const rateLimitKeyTypeEnum = pgEnum("rate_limit_key_type", ["ip", "email", "user"]);

// The hosted plan's subscription state, as the billing provider reports it.
// These are Paddle's own status names; a swap to another provider maps onto
// them in its IBillingService implementation. Null on `users` means the
// account has never had a subscription.
export const subscriptionStatusEnum = pgEnum("subscription_status", [
	"trialing",
	"active",
	"past_due",
	"paused",
	"canceled",
]);

export const users = pgTable("users", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	username: varchar({ length: 255 }).notNull(),
	email: varchar({ length: 255 }).notNull().unique(),
	email_verified: boolean().notNull().default(false),
	password: varchar(),
	google_id: varchar().unique(),
	// Apple's stable per-team user identifier (the identity token's `sub`).
	apple_id: varchar().unique(),
	// Epoch ms until which the account is suspended, or null when it is not.
	// Enforced in authorizeRequest, so it stops both API keys and web sessions.
	// A timestamp rather than a boolean so a suspension can lapse on its own.
	suspended_until: bigint({ mode: "number" }),
	// Hosted-plan subscription state (issue #132), written only by the billing
	// webhook. Null status = never subscribed.
	subscription_status: subscriptionStatusEnum(),
	// Epoch ms the account is paid through: the end of the last billing period
	// the provider reported. Kept on cancellation, because the customer has
	// paid up to it, so a lapse check is `paid_through < now`.
	paid_through: bigint({ mode: "number" }),
	// The provider's customer and subscription ids, so a webhook can be matched
	// to the account and so a portal session can be opened later. An account
	// tracks one subscription: the one the provider created most recently.
	billing_customer_id: varchar({ length: 255 }),
	billing_subscription_id: varchar({ length: 255 }),
	// Epoch ms the provider created the tracked subscription. A webhook about
	// a different subscription takes the account over only when that one was
	// created later, so an old subscription's events cannot unseat the new one.
	billing_subscription_created_at: bigint({ mode: "number" }),
	// Written by the checkout (#133), not by the webhook. The provider's
	// customer for this account's verified address, claimed when the owner
	// first opened a checkout. The portal opens for this customer only:
	// `billing_customer_id` is whatever customer the payment ended up under.
	billing_checkout_customer_id: varchar({ length: 255 }),
	// The last checkout transaction opened for the account. It can still be
	// paid until it is paid or canceled, and a paid one may not have reached
	// the webhook yet, so the next checkout and the account's deletion ask the
	// provider about it.
	billing_checkout_transaction_id: varchar({ length: 255 }),
	// Epoch ms a cancellation the provider has accepted takes effect, or null
	// when none is scheduled. The status stays live until then, but no
	// further charge is due, which is what the account-deletion guard asks.
	subscription_cancels_at: bigint({ mode: "number" }),
	// Epoch ms a paused subscription is scheduled to resume, or null. A paused
	// subscription with this set will be charged again.
	subscription_resumes_at: bigint({ mode: "number" }),
	// Epoch MICROseconds `occurred_at` of the last webhook event applied —
	// the provider stamps events to the microsecond, and two events inside
	// one millisecond must still order. Webhooks are delivered at least once
	// and in no guaranteed order, so an event older than this is dropped
	// rather than applied. Only ever compared, never shown.
	subscription_updated_at: bigint({ mode: "number" }),
	// Complimentary plan (issue #135): an account the hosted plan does not
	// bill — the accounts that existed at billing launch, and later comps for
	// support goodwill. Deliberately separate from the subscription columns
	// above: those belong to the billing webhook, which overwrites them on
	// every event, and nothing the provider sends can grant or remove a comp.
	// Written only by the `pnpm billing:comp` command and the launch backfill.
	//
	// Epoch ms the comp was granted, or null when the account has none.
	complimentary_since: bigint({ mode: "number" }),
	// Epoch ms the comp ends, or null when it never does. A comp past this
	// instant has lapsed and grants nothing.
	complimentary_until: bigint({ mode: "number" }),
	// Why the comp was granted — an operator's note, never shown to clients.
	complimentary_reason: varchar({ length: 255 }),
	// Raised whenever the account's other sign-ins must end (#287): a
	// completed password reset ends every session, a password change every
	// session but the one that made it. A session cookie is sealed, not
	// stored, so it cannot be deleted from here; instead each sign-in stamps
	// the version it was issued under into the cookie, and `assertAccountActive`
	// refuses a cookie whose version is not the current one. A cookie from
	// before this column reads as 0, so it keeps working until the first raise.
	session_version: integer().notNull().default(0),
}, (table) => [
	// The webhook looks an account up by the subscription it names, and a
	// subscription belongs to one account only.
	uniqueIndex("users_billing_subscription_id_idx").on(table.billing_subscription_id),
	// One account per claimed customer, or two accounts would share a portal.
	uniqueIndex("users_billing_checkout_customer_id_idx").on(table.billing_checkout_customer_id),
	// A comp is granted with a reason and may have an end; neither exists
	// without the grant, and an end before the grant would be a comp that
	// never applied.
	check(
		"users_complimentary_consistent",
		sql`(${table.complimentary_since} IS NULL AND ${table.complimentary_until} IS NULL AND ${table.complimentary_reason} IS NULL)
		OR (${table.complimentary_since} IS NOT NULL AND ${table.complimentary_reason} IS NOT NULL
			AND (${table.complimentary_until} IS NULL OR ${table.complimentary_until} > ${table.complimentary_since}))`,
	),
]);

export const apiKeys = pgTable("api_keys", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer().references(() => users.id).notNull(),
	// SHA-256 hash (hex) of the API key. The plaintext key is shown to the
	// user once at creation and never stored.
	key_hash: varchar({ length: 255 }).notNull().unique(),
	name: varchar({ length: 255 }).notNull(),
	permission: apiKeyPermissionEnum().notNull().default("read_only"),
	created_at: bigint({ mode: "number" }).notNull(),
}, (table) => [
	// The settings page lists an account's keys, and deleting the account
	// removes them, both by user_id.
	index("api_keys_user_id_idx").on(table.user_id),
]);

// The running timer. An account has at most one, which is why every read here
// is "the flow for this user" rather than a lookup by id. The unique constraint
// on `user_id` is what makes that the database's rule rather than a convention
// the services keep: without it two requests arriving together both see no flow
// and both insert one, and the loser's row is then unreachable forever.
export const timeFlows = pgTable("time_flows", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull()
		.unique(),
	time_bucket_id: integer()
		.references(() => timeBuckets.id)
		.notNull(),
	description: varchar({ length: 255 }),
	start_time: bigint({ mode: "number" }).notNull(),
});

export const timeBuckets = pgTable("time_buckets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	deleted: boolean().notNull().default(false)
}, (table) => [
	// Every catalog read is "this user's buckets".
	index("time_buckets_user_id_idx").on(table.user_id),
]);

/**
 * Entries longer than this many seconds are "long": a timer left running and
 * banked whole, or a deliberate multi-day entry. They are rare, and a partial
 * index holds just them, so a read of the entries overlapping a range can
 * bound every other entry's `end_time` to `(rangeStart, rangeEnd + this)` on
 * `time_entries_user_id_end_time_idx` (an entry this short that overlaps the
 * range ends before `rangeEnd + this`) and find the long ones in the small
 * index. Spelled as a literal in the index predicate and in the queries,
 * because PostgreSQL proves a partial index usable only against a constant.
 */
export const LONG_ENTRY_SECONDS = 86_400;

export const timeEntries = pgTable("time_entries", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_bucket_id: integer()
		.references(() => timeBuckets.id)
		.notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	start_time: bigint({ mode: "number" }).notNull(),
	end_time: bigint({ mode: "number" }).notNull(),
	description: varchar({ length: 255 }),
}, (table) => [
	index("time_entries_user_id_start_time_id_idx").on(table.user_id, table.start_time, table.id),
	index("time_entries_user_id_time_bucket_id_idx").on(table.user_id, table.time_bucket_id),
	// Nearly every read of this table is "one user's entries, by end time": the
	// per-day percentage ranges, the bucket totals, and the earliest-entry
	// lookup behind the calendar's first-entry cutoff. Postgres does not index
	// foreign keys on its own, so without this each of those is a sequential
	// scan of every user's entries.
	index("time_entries_user_id_end_time_idx").on(table.user_id, table.end_time),
	// The long entries alone (see LONG_ENTRY_SECONDS), so reads of a range
	// stay bounded on the index above and still find an entry spanning it.
	index("time_entries_user_id_long_end_time_idx")
		.on(table.user_id, table.end_time)
		.where(sql`${table.end_time} - ${table.start_time} > 86400`),
	// A finished entry always occupies time. Services check this on every write
	// path, but the check is the backstop: a duration is `end_time -
	// start_time`, so a reversed row silently subtracts from bucket totals,
	// goal percentages and the day-record cache wherever it is summed. The
	// running flow has no end time and lives in `time_flows`, so nothing
	// legitimate is excluded.
	check("time_entries_start_before_end", sql`${table.start_time} < ${table.end_time}`),
]);

export const timeGoals = pgTable("time_goals", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	favorite: boolean().notNull(),
	weight: decimal().notNull().default("1"),
	hash: text()
}, (table) => [
	// Every goal read starts from "this user's goals", including the active-goal
	// lookup behind each uncached day.
	index("time_goals_user_id_idx").on(table.user_id),
]);

export const timeGoalBuckets = pgTable("time_goal_buckets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	time_bucket_id: integer()
		.references(() => timeBuckets.id)
		.notNull(),
}, (table) => [
	index("time_goal_buckets_time_bucket_id_idx").on(table.time_bucket_id),
	// Loaded per goal by getGoalsWithRelationsByIds on every uncached day, and
	// joined onto the goal list. Unique: a bucket counts towards a goal once,
	// and a repeated link summed every entry in that bucket once per link
	// (migration 0032 removed the old repeats).
	uniqueIndex("time_goal_buckets_time_goal_id_time_bucket_id_idx").on(table.time_goal_id, table.time_bucket_id),
]);

export const timeGoalRanges = pgTable("time_goal_ranges", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	minimum: bigint({ mode: "number" }),
	maximum: bigint({ mode: "number" }),
	time_type: goalTimeTypeEnum().notNull(),
}, (table) => [
	// Read by goal on every uncached day and on the goal form. Unique: one
	// range per day type, since `resolveGoalRange` takes the first match and a
	// second one made the day's target depend on row order.
	uniqueIndex("time_goal_ranges_time_goal_id_time_type_idx").on(table.time_goal_id, table.time_type),
]);

export const timeGoalPeriods = pgTable("time_goal_periods", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	start_time: bigint({ mode: "number" }).notNull(),
	end_time: bigint({ mode: "number" }) // null if the goal is currently active
}, (table) => [
	// Joined onto time_goals by goal id wherever "active at this moment" is
	// decided: the goal list, the active-goal lookup on every uncached day, and
	// the end-of-period update when a goal is edited.
	index("time_goal_periods_time_goal_id_idx").on(table.time_goal_id),
]);

// A one-off replacement for a goal's min/max window on a single day. When an
// override exists for (goal, date), it takes the place of the goal's
// time-range for that day in every percentage calculation.
export const timeGoalOverrides = pgTable("time_goal_overrides", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	date: date().notNull(),
	minimum: bigint({ mode: "number" }),
	maximum: bigint({ mode: "number" }),
	reason: varchar({ length: 255 }).notNull(),
}, (table) => [
	// Every percentage calculation asks "overrides for these goals on this
	// date", and the cached-day read joins on the same pair. Unique: a second
	// override for the same day made the cached read return the goal twice
	// (migration 0032 removed the old repeats).
	uniqueIndex("time_goal_overrides_time_goal_id_date_idx").on(table.time_goal_id, table.date),
]);

// The IANA zone reference table, seeded by migration. Names are unique: they are
// how the app looks a zone up (`getTimezoneByName`), so a duplicate would make
// the lookup ambiguous.
export const timeZones = pgTable("time_zones", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull().unique(),
});

export const settings = pgTable("settings", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	timezone_id: integer()
		.references(() => timeZones.id)
		.notNull(),
	entry_fill_type: entryFillTypeEnum().notNull().default("end_time"),
	goal_percentage_calculation_type: goalPercentageCalculationTypeEnum().notNull().default("weight_per_goal"),
	day_completion_style: dayCompletionStyleEnum().notNull().default("dot"),
	forgotten_timer_hours: integer().notNull().default(4),
	clock_format: clockFormatEnum().notNull().default("automatic"),
}, (table) => [
	// Read by user_id on nearly every request (timezone, split type), and the
	// table holds a row for every account.
	index("settings_user_id_idx").on(table.user_id),
]);

export const userTimezoneHistory = pgTable("user_timezone_history", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	timezone_id: integer()
		.references(() => timeZones.id)
		.notNull(),
	changed_at: bigint({ mode: "number" }).notNull(),
	changed_by: varchar({ length: 255 }).notNull(),
}, (table) => [
	// Read one account's chronological timeline once per report.
	index("user_timezone_history_user_id_changed_at_idx").on(table.user_id, table.changed_at),
]);

export const dayRecords = pgTable("day_records", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	date: date().notNull(),
	cached_percentage: decimal().notNull(),
	last_updated: date().notNull(),
}, (table) => [
    uniqueIndex("day_records_user_id_date_idx").on(table.user_id, table.date),
    check("day_records_percentage_finite", sql`${table.cached_percentage} NOT IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)`),
]);

export const dayRecordGoalInstances = pgTable("day_record_goal_instances", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	day_record_id: integer()
		.references(() => dayRecords.id)
		.notNull(),
	time_goal_id: integer()
		.references(() => timeGoals.id)
		.notNull(),
	last_updated: date().notNull(),
	duration: bigint({ mode: "number" }).notNull(),
	cached_time_minimum: bigint({ mode: "number" }),
	cached_time_maximum: bigint({ mode: "number" }),
}, (table) => [
	index("day_record_goal_instances_time_goal_id_idx").on(table.time_goal_id),
	// getDayRecordGoalInstancesWithGoal fetches by day_record_id once per cached
	// day on the grid. This is the fastest-growing table (goals x days), so the
	// FK scan it replaces degrades faster than any other here.
	index("day_record_goal_instances_day_record_id_idx").on(table.day_record_id),
]);

export const emailVerificationTokens = pgTable("email_verification_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	sent_to: varchar({ length: 255 }).notNull(),
	token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
	// Tokens are inserted inactive before calling the mail provider and
	// activated only after delivery is accepted, so a failed send whose
	// cleanup delete also fails never leaves a redeemable token behind.
	active: boolean().notNull().default(true),
	// Epoch seconds the link verified the account, or null while unused.
	// Consumed rows stay until `expires_at` so reopening a used link reports
	// that the email is already verified instead of claiming a typo (ACC-10).
	used_at: bigint({ mode: "number" }),
}, (table) => [
	index("email_verification_tokens_token_idx").on(table.token),
	index("email_verification_tokens_user_id_idx").on(table.user_id),
	index("email_verification_tokens_expires_at_idx").on(table.expires_at),
]);

export const passwordResetTokens = pgTable("password_reset_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
	active: boolean().notNull().default(true),
}, (table) => [
	index("password_reset_tokens_token_idx").on(table.token),
	index("password_reset_tokens_user_id_idx").on(table.user_id),
	index("password_reset_tokens_expires_at_idx").on(table.expires_at),
]);

// An email change waiting for the new address to confirm it (#319). The
// account keeps `old_email` until `token` (mailed to `new_email`) is used;
// `cancel_token` goes to the old address in a notice and withdraws the
// change. At most one per account: a new request replaces the last. Both
// tokens are stored as `hashOneTimeToken` digests, and the row is inserted
// inactive and activated once the confirmation mail is accepted, like the
// token tables above.
export const emailChangeRequests = pgTable("email_change_requests", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	old_email: varchar({ length: 255 }).notNull(),
	new_email: varchar({ length: 255 }).notNull(),
	token: varchar({ length: 255 }).notNull(),
	cancel_token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
	active: boolean().notNull().default(false),
}, (table) => [
	uniqueIndex("email_change_requests_user_id_idx").on(table.user_id),
	uniqueIndex("email_change_requests_token_idx").on(table.token),
	uniqueIndex("email_change_requests_cancel_token_idx").on(table.cancel_token),
]);

// Emailed confirmation codes that let OAuth-only accounts (no password to
// re-enter) confirm account deletion.
export const accountDeletionTokens = pgTable("account_deletion_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	token: varchar({ length: 255 }).notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
	active: boolean().notNull().default(true),
}, (table) => [
	index("account_deletion_tokens_token_idx").on(table.token),
	index("account_deletion_tokens_user_id_idx").on(table.user_id),
]);

// Storage table for rate-limiter-flexible (RateLimiterPostgres). The library
// reads and writes this table directly, so it is NOT accessed through the
// repository/service layer and intentionally has no row/service model. The
// column shape must match what RateLimiterPostgres expects: key (PK), points,
// expire. We create it via this migration and pass `tableCreated: true` to the
// limiter so it never tries to create the table itself at runtime.
export const rateLimits = pgTable("rate_limits", {
	key: varchar({ length: 255 }).primaryKey(),
	points: integer().notNull().default(0),
	expire: bigint({ mode: "number" }),
});

// The violation log, written from the rejection branch of
// RateLimitService.consume. Deliberately not linked to `users`: most keys are
// an IP or an email that may belong to no account, and the log has to outlive
// an account it helped get suspended (a suspended account cannot delete
// itself; authorizeRequest refuses it). Because nothing cascades, account
// deletion removes the rows keyed on the account's id or email itself
// (UserService.deleteAccount), as the privacy policy says.
//
// One row per (action, key, window) rather than per rejected request. Once a
// key is over its limit *every* further request is rejected, so a row per
// rejection would let an attacker grow this table and its indexes for as long
// as they cared to keep sending — the write side of the very abuse the table
// exists to record. Collapsing on the window bounds it to one row per key per
// limit period and keeps the volume as `attempts`, which is the number worth
// looking at anyway.
export const rateLimitViolations = pgTable("rate_limit_violations", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	// The RateLimitAction name, e.g. "signupIp". Not a pg enum: adding a limit
	// should not need a migration, and old rows must survive one being renamed.
	action: varchar({ length: 64 }).notNull(),
	key: varchar({ length: 255 }).notNull(),
	key_type: rateLimitKeyTypeEnum().notNull(),
	// The requester's IP where the endpoint knows it. Equal to `key` for
	// ip-keyed limits; null for the user-keyed ones behind an OAuth callback.
	// Most recent wins, since one email can be hit from many addresses.
	source_ip: varchar({ length: 45 }),
	// Start of the limit period this row aggregates, epoch ms, floored to a
	// multiple of the action's duration.
	window_start: bigint({ mode: "number" }).notNull(),
	// Rejected requests seen in that window. Always at least 1.
	attempts: integer().notNull().default(1),
	first_seen_at: bigint({ mode: "number" }).notNull(),
	occurred_at: bigint({ mode: "number" }).notNull(),
}, (table) => [
	// What makes the write an upsert, and therefore what bounds the table.
	uniqueIndex("rate_limit_violations_action_key_window_idx").on(
		table.action,
		table.key,
		table.window_start,
	),
	// The two ways the log is read: "what happened recently" and "everything
	// this key has done".
	index("rate_limit_violations_occurred_at_idx").on(table.occurred_at),
	index("rate_limit_violations_action_key_idx").on(table.action, table.key),
]);

export const tags = pgTable("tags", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	name: varchar({ length: 255 }).notNull(),
	code: varchar({ length: 255 }).notNull(),
	color: varchar({ length: 16 }).notNull(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
}, (table) => [
	// Every catalog read is "this user's tags".
	index("tags_user_id_idx").on(table.user_id),
]);

export const entryTags = pgTable("entry_tags", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	entry_id: integer()
		.references(() => timeEntries.id)
		.notNull(),
	tag_id: integer()
		.references(() => tags.id)
		.notNull(),
}, (table) => [
	// Read by entry_id on the day view and entry list; deleted by tag_id when a
	// tag is removed. Both FK filters are sequential scans without an index.
	index("entry_tags_entry_id_idx").on(table.entry_id),
	index("entry_tags_tag_id_idx").on(table.tag_id),
]);

export const flowTags = pgTable("flow_tags", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	flow_id: integer()
		.references(() => timeFlows.id)
		.notNull(),
	tag_id: integer()
		.references(() => tags.id)
		.notNull(),
}, (table) => [
	index("flow_tags_flow_id_idx").on(table.flow_id),
	index("flow_tags_tag_id_idx").on(table.tag_id),
]);

// One row per widget placed on a user's dashboard. `widget_type` is a key into
// the shared widget catalog (validated in the service, not a pg enum, so adding
// widget types needs no migration); `position` is the display order; `config`
// holds optional per-instance settings, typed via the shared config union.
export const dashboardWidgets = pgTable("dashboard_widgets", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	widget_type: varchar({ length: 255 }).notNull(),
	position: integer().notNull(),
	config: jsonb().$type<DashboardWidgetConfig>(),
}, (table) => [
	// The dashboard loads and replaces one user's widgets by user_id.
	index("dashboard_widgets_user_id_idx").on(table.user_id),
]);

// Browser triggers the account keeps in sync (the extension in `extension/`
// also keeps triggers of its own that never reach this table). `uuid` is the
// id the creating client picked, unique within the account rather than
// globally, so a trigger keeps its id when it moves between one browser and
// the account and a retried create cannot make two. `definition` holds the
// rule itself, validated on every write by `normalizeTriggerDefinition`
// (shared/triggers/definition.ts); `position` is the order the extension
// shows and runs them in. Times are epoch ms.
export const browserTriggers = pgTable("browser_triggers", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	uuid: uuid().notNull(),
	name: varchar({ length: 255 }).notNull(),
	enabled: boolean().notNull().default(true),
	position: integer().notNull(),
	definition: jsonb().$type<TriggerDefinition>().notNull(),
	created_at: bigint({ mode: "number" }).notNull(),
	updated_at: bigint({ mode: "number" }).notNull(),
}, (table) => [
	// Every read is one account's triggers, and its leading column serves that.
	uniqueIndex("browser_triggers_user_id_uuid_idx").on(table.user_id, table.uuid),
]);

// Short-lived codes from the "connect a client" flow (the browser extension's
// sign-in): a signed-in browser session approves a client, which receives a
// code and trades it, with the PKCE verifier only it holds, for an API key.
// `code` is a `hashOneTimeToken` digest, never the code. `session_version` is
// the account's version when the code was approved, so a password reset in
// between leaves the code unable to mint a key. A code is deleted when used.
export const clientAuthorizationCodes = pgTable("client_authorization_codes", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	code: varchar({ length: 255 }).notNull(),
	code_challenge: varchar({ length: 255 }).notNull(),
	client_name: varchar({ length: 255 }).notNull(),
	session_version: integer().notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
}, (table) => [
	uniqueIndex("client_authorization_codes_code_idx").on(table.code),
	index("client_authorization_codes_user_id_idx").on(table.user_id),
	index("client_authorization_codes_expires_at_idx").on(table.expires_at),
]);

// OAuth sign-in for AI assistants and other MCP clients (`/mcp`, docs/mcp.md).
// A client registers itself (RFC 7591) with no proof of who it is, so a row
// says only what the client claimed and where its codes may be sent. Rows no
// account is connected through are swept once `last_used_at` is old.
export const oauthClients = pgTable("oauth_clients", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	/** The public identifier the client sends; not a secret. */
	client_id: varchar({ length: 64 }).notNull().unique(),
	name: varchar({ length: 255 }).notNull(),
	redirect_uris: text().array().notNull(),
	created_at: bigint({ mode: "number" }).notNull(),
	last_used_at: bigint({ mode: "number" }).notNull(),
});

// One approval on `/oauth/authorize`, waiting to be traded for tokens. As with
// `client_authorization_codes`: `code` is a `hashOneTimeToken` digest, the
// session version makes a password reset void it, and using it deletes it.
export const oauthAuthorizationCodes = pgTable("oauth_authorization_codes", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer().references(() => users.id).notNull(),
	oauth_client_id: integer().references(() => oauthClients.id, { onDelete: "cascade" }).notNull(),
	code: varchar({ length: 64 }).notNull().unique(),
	code_challenge: varchar({ length: 64 }).notNull(),
	redirect_uri: text().notNull(),
	permission: apiKeyPermissionEnum().notNull(),
	session_version: integer().notNull(),
	expires_at: bigint({ mode: "number" }).notNull(),
}, (table) => [
	index("oauth_authorization_codes_user_id_idx").on(table.user_id),
	index("oauth_authorization_codes_oauth_client_id_idx").on(table.oauth_client_id),
	index("oauth_authorization_codes_expires_at_idx").on(table.expires_at),
]);

// An app connected to an account: what the settings page lists, and what
// disconnecting deletes, tokens included. Treated like an API key: a password
// reset removes it, a password change does not.
export const oauthGrants = pgTable("oauth_grants", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer().references(() => users.id).notNull(),
	oauth_client_id: integer().references(() => oauthClients.id, { onDelete: "cascade" }).notNull(),
	permission: apiKeyPermissionEnum().notNull(),
	created_at: bigint({ mode: "number" }).notNull(),
	/** When tokens were last issued, so accurate to about an hour. */
	last_used_at: bigint({ mode: "number" }).notNull(),
}, (table) => [
	uniqueIndex("oauth_grants_user_client_idx").on(table.user_id, table.oauth_client_id),
	index("oauth_grants_oauth_client_id_idx").on(table.oauth_client_id),
]);

export const oauthTokenKindEnum = pgEnum("oauth_token_kind", ["access", "refresh"]);

// The tokens of a grant, as `hashOneTimeToken` digests. `used_at` is set on a
// refresh token when it is traded: the row stays, so that a second use long
// after the first is recognized as a stolen token.
export const oauthTokens = pgTable("oauth_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	oauth_grant_id: integer().references(() => oauthGrants.id, { onDelete: "cascade" }).notNull(),
	kind: oauthTokenKindEnum().notNull(),
	token_hash: varchar({ length: 64 }).notNull().unique(),
	expires_at: bigint({ mode: "number" }).notNull(),
	used_at: bigint({ mode: "number" }),
}, (table) => [
	index("oauth_tokens_oauth_grant_id_idx").on(table.oauth_grant_id),
	index("oauth_tokens_expires_at_idx").on(table.expires_at),
]);

// The refresh token Apple issued for the account's Sign in with Apple, kept for
// one purpose: revoking it when the account is deleted or Apple is unlinked.
// One per Apple client, because the iOS app (its bundle ID) and the website
// (its Services ID) are different clients and Apple revokes a token only for
// the client it was issued to. `sealed_token` is encrypted (`sealedSecret.ts`),
// never the token. An account has rows only while `users.apple_id` is set:
// whatever clears that column deletes them.
export const appleRefreshTokens = pgTable("apple_refresh_tokens", {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	user_id: integer()
		.references(() => users.id)
		.notNull(),
	client_id: varchar({ length: 255 }).notNull(),
	sealed_token: text().notNull(),
}, (table) => [
	uniqueIndex("apple_refresh_tokens_user_id_client_id_idx").on(table.user_id, table.client_id),
]);

// Relations (Copy Pasted from drizzle/relations)

export const timeGoalRangesRelations = relations(timeGoalRanges, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalRanges.time_goal_id],
		references: [timeGoals.id]
	}),
}));

export const timeGoalsRelations = relations(timeGoals, ({one, many}) => ({
	timeGoalRanges: many(timeGoalRanges),
	user: one(users, {
		fields: [timeGoals.user_id],
		references: [users.id]
	}),
	timeGoalBuckets: many(timeGoalBuckets),
	dayRecordGoalInstances: many(dayRecordGoalInstances),
	timeGoalPeriods: many(timeGoalPeriods),
	timeGoalOverrides: many(timeGoalOverrides),
}));

export const timeGoalOverridesRelations = relations(timeGoalOverrides, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalOverrides.time_goal_id],
		references: [timeGoals.id]
	}),
}));

export const dayRecordsRelations = relations(dayRecords, ({one, many}) => ({
	user: one(users, {
		fields: [dayRecords.user_id],
		references: [users.id]
	}),
	dayRecordGoalInstances: many(dayRecordGoalInstances),
}));

export const usersRelations = relations(users, ({many}) => ({
	dayRecords: many(dayRecords),
	timeGoals: many(timeGoals),
	timeEntries: many(timeEntries),
	timeFlows: many(timeFlows),
	timeBuckets: many(timeBuckets),
	settings: many(settings),
	timeGoalPeriods: many(timeGoalPeriods),
	userTimezoneHistories: many(userTimezoneHistory),
	apiKeys: many(apiKeys),
	dashboardWidgets: many(dashboardWidgets),
	browserTriggers: many(browserTriggers),
}));

export const browserTriggersRelations = relations(browserTriggers, ({ one }) => ({
	user: one(users, {
		fields: [browserTriggers.user_id],
		references: [users.id],
	}),
}));

export const dashboardWidgetsRelations = relations(dashboardWidgets, ({ one }) => ({
	user: one(users, {
		fields: [dashboardWidgets.user_id],
		references: [users.id],
	}),
}));

export const apiKeysRelations = relations(apiKeys, ({one}) => ({
	user: one(users, {
		fields: [apiKeys.user_id],
		references: [users.id]
	}),
}));

export const timeEntriesRelations = relations(timeEntries, ({one}) => ({
	timeBucket: one(timeBuckets, {
		fields: [timeEntries.time_bucket_id],
		references: [timeBuckets.id]
	}),
	user: one(users, {
		fields: [timeEntries.user_id],
		references: [users.id]
	}),
}));

export const timeBucketsRelations = relations(timeBuckets, ({one, many}) => ({
	timeEntries: many(timeEntries),
	timeFlows: many(timeFlows),
	user: one(users, {
		fields: [timeBuckets.user_id],
		references: [users.id]
	}),
	timeGoalBuckets: many(timeGoalBuckets),
}));

export const timeFlowsRelations = relations(timeFlows, ({one}) => ({
	user: one(users, {
		fields: [timeFlows.user_id],
		references: [users.id]
	}),
	timeBucket: one(timeBuckets, {
		fields: [timeFlows.time_bucket_id],
		references: [timeBuckets.id]
	}),
}));

export const timeGoalBucketsRelations = relations(timeGoalBuckets, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalBuckets.time_goal_id],
		references: [timeGoals.id]
	}),
	timeBucket: one(timeBuckets, {
		fields: [timeGoalBuckets.time_bucket_id],
		references: [timeBuckets.id]
	}),
}));

export const settingsRelations = relations(settings, ({one}) => ({
	user: one(users, {
		fields: [settings.user_id],
		references: [users.id]
	}),
	timeZone: one(timeZones, {
		fields: [settings.timezone_id],
		references: [timeZones.id]
	}),
}));

export const timeZonesRelations = relations(timeZones, ({many}) => ({
	settings: many(settings),
	userTimezoneHistories: many(userTimezoneHistory),
}));

export const dayRecordGoalInstancesRelations = relations(dayRecordGoalInstances, ({one}) => ({
	dayRecord: one(dayRecords, {
		fields: [dayRecordGoalInstances.day_record_id],
		references: [dayRecords.id]
	}),
	timeGoal: one(timeGoals, {
		fields: [dayRecordGoalInstances.time_goal_id],
		references: [timeGoals.id]
	}),
}));

export const timeGoalPeriodsRelations = relations(timeGoalPeriods, ({one}) => ({
	timeGoal: one(timeGoals, {
		fields: [timeGoalPeriods.time_goal_id],
		references: [timeGoals.id]
	}),
	user: one(users, {
		fields: [timeGoalPeriods.user_id],
		references: [users.id]
	}),
}));

export const userTimezoneHistoryRelations = relations(userTimezoneHistory, ({one}) => ({
	user: one(users, {
		fields: [userTimezoneHistory.user_id],
		references: [users.id]
	}),
	timeZone: one(timeZones, {
		fields: [userTimezoneHistory.timezone_id],
		references: [timeZones.id]
	}),
}));

export const emailVerificationTokensRelations = relations(emailVerificationTokens, ({one}) => ({
	user: one(users, {
		fields: [emailVerificationTokens.user_id],
		references: [users.id]
	}),
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({one}) => ({
	user: one(users, {
		fields: [passwordResetTokens.user_id],
		references: [users.id]
	}),
}));

export const accountDeletionTokensRelations = relations(accountDeletionTokens, ({one}) => ({
	user: one(users, {
		fields: [accountDeletionTokens.user_id],
		references: [users.id]
	}),
}));

export const emailChangeRequestsRelations = relations(emailChangeRequests, ({one}) => ({
	user: one(users, {
		fields: [emailChangeRequests.user_id],
		references: [users.id]
	}),
}));

export const tagsRelations = relations(tags, ({one}) => ({
	user: one(users, {
		fields: [tags.user_id],
		references: [users.id]
	}),
}));

export const entryTagsRelations = relations(entryTags, ({one}) => ({
	entry: one(timeEntries, {
		fields: [entryTags.entry_id],
		references: [timeEntries.id]
	}),
	tag: one(tags, {
		fields: [entryTags.tag_id],
		references: [tags.id]
	}),
}));

export const flowTagsRelations = relations(flowTags, ({one}) => ({
	flow: one(timeFlows, {
		fields: [flowTags.flow_id],
		references: [timeFlows.id]
	}),
	tag: one(tags, {
		fields: [flowTags.tag_id],
		references: [tags.id]
	}),
}));

// Durable receipts survive entry edits/deletion; only account deletion clears them.
export const importRows = pgTable("import_rows", {
    user_id: integer().references(() => users.id, { onDelete: "cascade" }).notNull(),
    fingerprint: varchar({ length: 64 }).notNull(),
}, (table) => [uniqueIndex("import_rows_user_fingerprint_idx").on(table.user_id, table.fingerprint)]);
