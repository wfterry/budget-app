CREATE TABLE "payee_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"account_id" uuid,
	"match_text" text NOT NULL,
	"match_type" text NOT NULL,
	"amount_min_cents" bigint,
	"amount_max_cents" bigint,
	"rename_to" text,
	"sets_category_id" uuid,
	"sets_transfer" boolean,
	"priority" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	CONSTRAINT "payee_rule_match_type_check" CHECK ("payee_rule"."match_type" in ('contains','starts','equals','regex'))
);
--> statement-breakpoint
ALTER TABLE "payee_rule" ADD CONSTRAINT "payee_rule_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payee_rule" ADD CONSTRAINT "payee_rule_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payee_rule" ADD CONSTRAINT "payee_rule_sets_category_id_category_id_fk" FOREIGN KEY ("sets_category_id") REFERENCES "public"."category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payee_rule_household_idx" ON "payee_rule" USING btree ("household_id");