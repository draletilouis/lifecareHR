ALTER TABLE "module_settings" ALTER COLUMN "enabled" SET DEFAULT '{"people","contracts","inventory","tax","tasks"}';--> statement-breakpoint
ALTER TABLE "module_settings" ADD COLUMN "tax_config" jsonb;--> statement-breakpoint
ALTER TABLE "stock_items" ADD COLUMN "tax_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_journals" ADD COLUMN "tax" jsonb;--> statement-breakpoint
UPDATE module_settings SET enabled = array_append(enabled, 'tax'), revision = revision + 1
WHERE NOT ('tax' = ANY(enabled)) AND NOT ('tax' = ANY(restricted));
