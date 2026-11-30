ALTER TABLE "import_row" ADD COLUMN "payee_display" text;--> statement-breakpoint
ALTER TABLE "import_row" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "import_row" ADD COLUMN "is_transfer" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "import_row" ADD COLUMN "applied_rule_id" uuid;