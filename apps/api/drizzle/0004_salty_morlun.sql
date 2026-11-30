ALTER TABLE "import_row" RENAME COLUMN "line" TO "row_index";--> statement-breakpoint
ALTER TABLE "category" ADD CONSTRAINT "category_kind_check" CHECK ("category"."kind" in ('income','expense'));
