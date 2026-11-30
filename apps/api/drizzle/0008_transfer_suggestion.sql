CREATE TABLE "transfer_suggestion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"out_txn_id" uuid NOT NULL,
	"in_txn_id" uuid NOT NULL,
	"status" text DEFAULT 'suggested' NOT NULL,
	"days_apart" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfer_suggestion_pair_unique" UNIQUE("out_txn_id","in_txn_id"),
	CONSTRAINT "transfer_suggestion_status_check" CHECK ("transfer_suggestion"."status" in ('suggested','confirmed','rejected'))
);
--> statement-breakpoint
ALTER TABLE "transfer_suggestion" ADD CONSTRAINT "transfer_suggestion_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_suggestion" ADD CONSTRAINT "transfer_suggestion_out_txn_id_transaction_id_fk" FOREIGN KEY ("out_txn_id") REFERENCES "public"."transaction"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfer_suggestion" ADD CONSTRAINT "transfer_suggestion_in_txn_id_transaction_id_fk" FOREIGN KEY ("in_txn_id") REFERENCES "public"."transaction"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transfer_suggestion_household_idx" ON "transfer_suggestion" USING btree ("household_id");