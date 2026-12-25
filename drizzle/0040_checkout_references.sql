ALTER TABLE "users" ADD COLUMN "billing_checkout_customer_id" varchar(255);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "billing_checkout_transaction_id" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX "users_billing_checkout_customer_id_idx" ON "users" USING btree ("billing_checkout_customer_id");